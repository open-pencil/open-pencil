//! What the tree's expansions and records say about its places.

use open_pencil_fig::expand::{Occurrence, OccurrenceId};
use open_pencil_fig::index::RecordId;

use super::{Error, LayerId, Place, Source, Tree};

impl Tree<'_> {
    pub(super) fn occurrence(&self, place: Place) -> Occurrence {
        self.parts[place.part].expansion.occurrences[place.occurrence]
    }

    /// The occurrence `at`, while it is at or below a place.
    pub(super) fn within(&self, root: Place, at: OccurrenceId) -> Option<(Place, Occurrence)> {
        let place = Place {
            occurrence: at,
            ..root
        };
        (at < self.occurrence(root).end).then(|| (place, self.occurrence(place)))
    }

    /// The occurrences at and below a place, from its `from`th on.
    pub(super) fn below(&self, root: Place, from: usize) -> impl Iterator<Item = Place> + use<> {
        let end = usize::from(self.occurrence(root).end);
        (usize::from(root.occurrence) + from..end).map(move |at| Place {
            occurrence: OccurrenceId::from(at),
            ..root
        })
    }

    pub(super) fn children(&self, place: Place) -> Vec<Place> {
        let mut children = Vec::new();
        let mut at = self.occurrence(place).first_child;
        while at != OccurrenceId::NONE {
            let child = Place {
                occurrence: at,
                ..place
            };
            children.push(child);
            at = self.occurrence(child).next_sibling;
        }
        children
    }

    /// Each child of `target` with the child of `source` that places the same record. The two
    /// mostly hold the same children in the same order, so a search starts where the last ended.
    pub(super) fn pairs(&self, target: Place, source: Place) -> Vec<(Place, Option<Place>)> {
        let sources = self.children(source);
        let mut next = 0;
        self.children(target)
            .into_iter()
            .map(|child| {
                let record = self.occurrence(child).record;
                let found = (next..sources.len())
                    .chain(0..next)
                    .find(|&at| self.occurrence(sources[at]).record == record);
                if let Some(at) = found {
                    next = at + 1;
                }
                (child, found.map(|at| sources[at]))
            })
            .collect()
    }

    /// The content frame a slot shows.
    pub(super) fn slot_content(&self, slot: Place) -> Option<RecordId> {
        let slots = &self.parts[slot.part].expansion.slots;
        slots.get(&slot.occurrence).copied()
    }

    pub(super) fn layer_at(&self, place: Place) -> Option<LayerId> {
        self.parts[place.part].layers[usize::from(place.occurrence)]
    }

    /// Where a component was built.
    pub(super) fn component(&self, record: RecordId) -> Result<Place, Error> {
        self.components
            .get(&record)
            .copied()
            .ok_or(Error::Unmatched)
    }

    pub(super) fn record_of(&self, source: Source) -> RecordId {
        match source {
            Source::Record(record) | Source::Generated(record, _) => record,
            Source::Placed(place) => self.occurrence(place).record,
        }
    }

    pub(super) fn is_symbol(&self, record: RecordId) -> bool {
        self.document.index.records[record].ty == self.document.index.ids.symbol
    }

    pub(super) fn is_instance(&self, record: RecordId) -> bool {
        self.document.index.records[record].ty == self.document.index.ids.instance
    }

    /// Whether a record is kept beside the layers rather than being one: motion, or a variable.
    pub(super) fn is_apart(&self, record: RecordId) -> bool {
        let ids = &self.document.index.ids;
        let ty = self.document.index.records[record].ty;
        self.types.is_motion(ty) || ty == ids.variable || ty == ids.variable_set
    }
}
