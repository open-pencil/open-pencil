//! What the instances around a layer set on it, as the reader keeps it to record which fields an
//! instance overrides (`packages/fig/src/instance-overrides/materialize-instance.ts`).

use super::Properties;
use super::replay::Replay;
use crate::expand::OccurrenceId;
use crate::model::{GUID, NodeChange, NodeField};

/// What an instance's record sets on a layer it expanded, as the layer took it: without what a
/// component property or an inherited text style sets instead, and completed where it clears a
/// style.
#[derive(Debug, Clone, PartialEq)]
pub struct Claim {
    /// The instance whose record holds it.
    pub owner: OccurrenceId,
    pub fields: NodeChange,
    /// Fields it sets to nothing.
    pub cleared: Vec<NodeField>,
}

impl Properties<'_> {
    /// What instances' records set on one occurrence, in the order it took them
    /// (`propertyClaims` in `instance-overrides/occurrence/types.ts`). It replays the
    /// occurrence's layers, so ask only where its steps hold a claim.
    pub fn claims(&self, occurrence: OccurrenceId) -> crate::Result<Vec<Claim>> {
        let mut replay = Replay::new();
        replay.claims = Some(Vec::new());
        self.replay(occurrence, &mut replay)?;
        Ok(replay.claims.unwrap_or_default())
    }

    /// The properties the instances around one assign it, by definition, from its assignment
    /// list (`ownerAssignedProperties` in `instance-overrides/layers.ts`).
    pub fn assigned_by_owners(&self, list: u32) -> crate::Result<Vec<u64>> {
        let sources = self.expansion.assignment_lists.get(list as usize);
        let owners = sources.and_then(|sources| sources.get(1..));
        let assignments = self.records.assignments(owners.unwrap_or_default())?;
        let properties = assignments.iter().filter_map(|found| found.def_id.as_ref());
        Ok(properties.map(GUID::packed).collect())
    }
}
