//! Which component layer each layer inside an instance copies (`mapInstanceSourceChildren` in
//! `packages/fig/src/instance-overrides/source-children.ts`).

use open_pencil_fig::expand::{OccurrenceFlags, OccurrenceId};
use open_pencil_fig::index::RecordId;

use super::{Error, LayerId, Place, Tree};

/// The component layer an occurrence copies, and the instance whose copies it is among: the one
/// expanded against the component that holds the layer.
#[derive(Debug, Clone, Copy)]
pub(super) struct Copied {
    pub(super) layer: LayerId,
    pub(super) scope: OccurrenceId,
}

/// What each occurrence from `first` on copies.
pub(super) struct Copies {
    first: usize,
    copied: Vec<Option<Copied>>,
}

impl Copies {
    pub(super) fn get(&self, occurrence: OccurrenceId) -> Option<Copied> {
        self.copied[usize::from(occurrence) - self.first]
    }

    fn set(&mut self, occurrence: OccurrenceId, copied: Copied) {
        self.copied[usize::from(occurrence) - self.first] = Some(copied);
    }
}

/// Matches a tree's occurrences to the component layers they copy, within one component at a
/// time and never across an instance's edge.
pub(super) struct Matcher<'t, 'd> {
    tree: &'t Tree<'d>,
    /// The expansion the matched occurrences are in.
    part: usize,
    copies: Copies,
}

impl<'t, 'd> Matcher<'t, 'd> {
    /// What every occurrence at and below `root` copies.
    pub(super) fn copies(tree: &'t Tree<'d>, root: Place) -> Result<Copies, Error> {
        let first = usize::from(root.occurrence);
        let end = usize::from(tree.occurrence(root).end);
        let mut matcher = Matcher {
            tree,
            part: root.part,
            copies: Copies {
                first,
                copied: vec![None; end - first],
            },
        };
        matcher.visit(root.occurrence)?;
        Ok(matcher.copies)
    }

    fn at(&self, occurrence: OccurrenceId) -> Place {
        Place {
            part: self.part,
            occurrence,
        }
    }

    fn visit(&mut self, target: OccurrenceId) -> Result<(), Error> {
        if self.tree.occurrence(self.at(target)).main != RecordId::NONE {
            return self.expand(target);
        }
        for child in self.tree.children(self.at(target)) {
            self.visit(child.occurrence)?;
        }
        Ok(())
    }

    fn expand(&mut self, target: OccurrenceId) -> Result<(), Error> {
        let component = self.tree.occurrence(self.at(target)).main;
        let source = self.tree.component(component)?;
        self.children(target, source, target)
    }

    fn children(
        &mut self,
        target: OccurrenceId,
        source: Place,
        scope: OccurrenceId,
    ) -> Result<(), Error> {
        for (child, counterpart) in self.tree.pairs(self.at(target), source) {
            let counterpart = counterpart.ok_or(Error::Unmatched)?;
            let layer = self.tree.layer_at(counterpart).ok_or(Error::Unmatched)?;
            self.copies.set(child.occurrence, Copied { layer, scope });
            let placed = self.tree.occurrence(child);
            if placed.main != RecordId::NONE {
                self.expand(child.occurrence)?;
                self.slot_content(child.occurrence, counterpart, scope)?;
            } else if placed.flags.contains(OccurrenceFlags::SLOT) {
                for content in self.tree.children(child) {
                    self.visit(content.occurrence)?;
                }
            } else {
                self.children(child.occurrence, counterpart, scope)?;
            }
        }
        Ok(())
    }

    /// Content a nested instance's slot shows because the component holding the instance
    /// assigned it: copies of the component's layers. Content the instance assigned itself is
    /// its own.
    fn slot_content(
        &mut self,
        target: OccurrenceId,
        source: Place,
        scope: OccurrenceId,
    ) -> Result<(), Error> {
        for (child, counterpart) in self.tree.pairs(self.at(target), source) {
            let Some(counterpart) = counterpart else {
                continue;
            };
            if !self
                .tree
                .occurrence(child)
                .flags
                .contains(OccurrenceFlags::SLOT)
            {
                self.slot_content(child.occurrence, counterpart, scope)?;
            } else if self.tree.slot_content(child) == self.tree.slot_content(counterpart)
                && self.is_built(child, counterpart)
            {
                self.children(child.occurrence, counterpart, scope)?;
            }
        }
        Ok(())
    }

    /// Whether every layer below `target`, down to an instance, has one below `source`.
    fn is_built(&self, target: Place, source: Place) -> bool {
        self.tree
            .pairs(target, source)
            .into_iter()
            .all(|(child, counterpart)| {
                counterpart.is_some_and(|counterpart| {
                    self.tree.layer_at(counterpart).is_some()
                        && (self.tree.occurrence(child).main != RecordId::NONE
                            || self.is_built(child, counterpart))
                })
            })
    }
}
