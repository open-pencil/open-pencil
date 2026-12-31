//! The document's component loops, repaired as Figma repairs them, following
//! `packages/fig/src/instance-overrides/loops/index.ts`: it walks component definitions depth
//! first, in layer order across the document, and leaves out an instance whose choice in a
//! definition leads back into one still being walked. Only definitions that lead into a loop are
//! walked, each with the choices its expansion makes, so a swap whose layer is gone and an
//! instance whose own swap replaces its component count as they expand.

mod references;

use std::collections::HashSet;

use crate::expand::{Choice, Expansion, MAX_DEPTH};
use crate::index::{GuidMap, GuidSet, Index, NO_GUID, RecordId};
use references::{References, parent_of};

#[derive(Clone, Copy, PartialEq, Eq)]
enum Walk {
    Walking,
    Done,
}

/// A record and its descendants, in layer order.
fn subtree(index: &Index, record: RecordId) -> Vec<RecordId> {
    let mut order = Vec::new();
    let mut pending = vec![record];
    while let Some(next) = pending.pop() {
        order.push(next);
        pending.extend(index.children(next).iter().rev());
    }
    order
}

/// The component definition a record lies in, the record included.
fn definition_of(index: &Index, guid: u64) -> Option<u64> {
    let mut current = Some(guid);
    while let Some(id) = current {
        let record = &index.records[index.find(id)?];
        if record.ty == index.ids.symbol {
            return Some(id);
        }
        current = parent_of(index, id);
    }
    None
}

/// The component definition an instance chain ends at.
fn terminal_component(index: &Index, guid: u64) -> u64 {
    let mut current = guid;
    let mut seen = GuidSet::default();
    while seen.insert(current) {
        let Some(record) = index.find(current) else {
            return current;
        };
        let record = &index.records[record];
        if record.ty != index.ids.instance || record.component == NO_GUID {
            return current;
        }
        current = record.component;
    }
    current
}

/// The document's outermost records: its document record first, then any other parentless one.
fn roots(index: &Index) -> Vec<RecordId> {
    let parentless = index
        .records
        .iter_enumerated()
        .filter(|(_, record)| index.find(record.parent).is_none());
    let (documents, others): (Vec<_>, Vec<_>) =
        parentless.partition(|(_, record)| record.ty == index.ids.document);
    let mut documents: Vec<RecordId> = documents.into_iter().map(|(at, _)| at).collect();
    documents.extend(others.into_iter().map(|(at, _)| at));
    documents
}

struct Repair<'a> {
    index: &'a Index,
    references: References,
    dropped: GuidSet,
    state: GuidMap<u64, Walk>,
    /// The definitions being walked, outermost first, each with the instance whose choice
    /// entered it.
    stack: Vec<(u64, Option<u64>)>,
}

impl Repair<'_> {
    /// Whose choice a choice is: one made inside a slot's assigned content is the assigning
    /// instance's, as Figma leaves out that instance when the content leads back.
    fn chooser_of(&self, owner: u64) -> u64 {
        let mut seen = GuidSet::default();
        let mut current = owner;
        while seen.insert(current) {
            // A layer of a definition is that definition's own choice; slot content lives
            // outside them.
            if definition_of(self.index, current).is_some() {
                return current;
            }
            let mut assigner = None;
            let mut at = Some(current);
            while let (Some(id), None) = (at, assigner) {
                assigner = self.references.slot_assigners.get(&id).copied();
                at = parent_of(self.index, id);
            }
            match assigner {
                Some(assigner) => current = assigner,
                None => return current,
            }
        }
        owner
    }

    /// The components defined directly inside `component`'s definition, as choices it holds.
    fn held_definitions(&self, component: u64, order: &[RecordId]) -> Vec<Choice> {
        let index = self.index;
        order
            .iter()
            .map(|&at| &index.records[at])
            .filter(|record| {
                record.guid != component
                    && record.ty == index.ids.symbol
                    && record.parent != NO_GUID
                    && definition_of(index, record.parent) == Some(component)
            })
            .map(|record| Choice {
                owner: record.guid,
                component: record.guid,
                held: true,
            })
            .collect()
    }

    /// The choices `component`'s definition makes as it now expands, in layer order.
    fn discover(
        &self,
        record: RecordId,
        component: u64,
        layer: &GuidMap<u64, usize>,
        nested: &[Choice],
    ) -> Vec<Choice> {
        let made = Expansion::choices(self.index, &self.dropped, record);
        let mut choices: Vec<Choice> = made
            .into_iter()
            .map(|choice| Choice {
                owner: self.chooser_of(choice.owner),
                ..choice
            })
            .filter(|choice| definition_of(self.index, choice.owner) == Some(component))
            .chain(nested.iter().copied())
            .collect();
        choices.sort_by_key(|choice| layer.get(&choice.owner).copied().unwrap_or(0));
        choices
    }

    /// The instance to leave out when a definition leads back into `component` by holding it:
    /// the first one whose choice entered a definition after it. A component is never left out.
    fn entering_instance(&self, component: u64) -> Option<u64> {
        let from = self
            .stack
            .iter()
            .position(|&(walked, _)| walked == component)
            .map_or(0, |at| at + 1);
        self.stack[from..]
            .iter()
            .find_map(|&(_, entered_by)| entered_by)
    }

    fn is_component(&self, guid: u64) -> bool {
        self.index
            .find(guid)
            .is_some_and(|at| self.index.records[at].ty == self.index.ids.symbol)
    }

    fn walk(&mut self, record: RecordId, entered_by: Option<u64>) {
        let index = self.index;
        let component = index.records[record].guid;
        self.state.insert(component, Walk::Walking);
        self.stack.push((component, entered_by));
        let order = subtree(index, record);
        let layer: GuidMap<u64, usize> = order
            .iter()
            .enumerate()
            .map(|(at, &id)| (index.records[id].guid, at))
            .collect();
        // A component defined inside this one is expanded with it, so it is walked where it lies.
        let nested = self.held_definitions(component, &order);
        let mut choices = self.discover(record, component, &layer, &nested);
        let mut handled: HashSet<(u64, u64)> = HashSet::new();
        let mut next = 0;
        while let Some(&Choice {
            owner,
            component: chosen,
            held,
        }) = choices.get(next)
        {
            next += 1;
            if self.dropped.contains(&owner) || !handled.insert((owner, chosen)) {
                continue;
            }
            let target = terminal_component(index, chosen);
            match self.state.get(&target) {
                Some(Walk::Walking) => {
                    let instance = if held {
                        self.entering_instance(target)
                    } else {
                        Some(owner)
                    };
                    if let Some(instance) = instance {
                        self.dropped.insert(instance);
                    }
                }
                // An instance chain that leads back into itself ends without a component: the
                // read shows it empty, and there is no definition to walk. Past `MAX_DEPTH` the
                // expansion leaves the definition out, so there is none to walk either.
                None if self.references.reaching.contains(&target)
                    && self.is_component(target)
                    && self.stack.len() < MAX_DEPTH as usize =>
                {
                    let before = self.dropped.len();
                    if let Some(at) = index.find(target) {
                        self.walk(at, if held { None } else { Some(owner) });
                    }
                    // The deeper walk left instances out, so a later choice may have swapped
                    // through one: read the choices again, as the definition now expands.
                    if self.dropped.len() != before {
                        choices = self.discover(record, component, &layer, &nested);
                        next = 0;
                    }
                }
                _ => {}
            }
        }
        self.stack.pop();
        self.state.insert(component, Walk::Done);
    }
}

/// The instances a document's repair leaves out of their definitions because their component
/// would contain itself. A document without loops, as Figma and `OpenPencil` write them, has
/// none, and finding that walks no definition.
pub fn left_out(index: &Index) -> GuidSet {
    let references = References::of(index);
    if references.reaching.is_empty() {
        return GuidSet::default();
    }
    let mut repair = Repair {
        index,
        references,
        dropped: GuidSet::default(),
        state: GuidMap::default(),
        stack: Vec::new(),
    };
    for root in roots(index) {
        for at in subtree(index, root) {
            let record = &index.records[at];
            if record.ty == index.ids.symbol
                && repair.references.reaching.contains(&record.guid)
                && !repair.state.contains_key(&record.guid)
            {
                repair.walk(at, None);
            }
        }
    }
    repair.dropped
}
