//! The components a load builds, each after those it uses (`planComponentConstruction` in
//! `packages/fig/src/document/components.ts`).

use std::collections::{HashMap, HashSet};

use open_pencil_fig::index::RecordId;

use super::reach::Reached;
use super::{Error, Place, Tree};

/// A component to build.
pub(super) struct Planned {
    pub(super) record: RecordId,
    pub(super) place: Place,
}

#[derive(Default)]
pub(super) struct Plan {
    pub(super) components: Vec<Planned>,
    /// Components planned, or built by an earlier load.
    complete: HashSet<RecordId>,
    pending: HashSet<RecordId>,
    /// The definitions on the pages read, which are not expanded again.
    defined: HashMap<RecordId, Place>,
}

impl Plan {
    /// The components the expansions at `roots` place or define, in the order to build them.
    pub(super) fn of(tree: &mut Tree<'_>, roots: &[Place]) -> Result<Vec<Planned>, Error> {
        let mut plan = Self::default();
        for &root in roots {
            plan.define(tree, root);
        }
        for &root in roots {
            plan.visit(tree, root, 0)?;
        }
        Ok(plan.components)
    }

    /// Notes the definitions at and below a place. One inside an instance is a copy, and none.
    fn define(&mut self, tree: &Tree<'_>, place: Place) {
        let placed = tree.occurrence(place);
        if placed.shows_component() {
            return;
        }
        if tree.is_component(placed.record) {
            self.defined.insert(placed.record, place);
        }
        for child in tree.children(place) {
            self.define(tree, child);
        }
    }

    /// Plans what `root`'s occurrences need, from its `from`th on.
    fn visit(&mut self, tree: &mut Tree<'_>, root: Place, from: usize) -> Result<(), Error> {
        for place in tree.below(root, from) {
            let placed = tree.occurrence(place);
            if placed.shows_component() {
                self.ensure(tree, placed.main)?;
            }
            if tree.is_component(placed.record) && tree.reach.of(placed.record) == Reached::Content
            {
                self.ensure(tree, placed.record)?;
            }
        }
        Ok(())
    }

    fn ensure(&mut self, tree: &mut Tree<'_>, record: RecordId) -> Result<(), Error> {
        if self.complete.contains(&record) {
            return Ok(());
        }
        if tree.component(record).is_ok() {
            self.complete.insert(record);
            return Ok(());
        }
        if !self.pending.insert(record) {
            return Err(Error::ComponentCycle);
        }
        let place = match self.defined.get(&record) {
            Some(&place) => place,
            None => tree.expand(record)?,
        };
        self.visit(tree, place, 1)?;
        self.pending.remove(&record);
        self.complete.insert(record);
        self.components.push(Planned { record, place });
        Ok(())
    }
}
