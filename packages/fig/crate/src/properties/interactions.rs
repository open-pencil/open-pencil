//! An instance's claims on its layers' interactions, merged by id rather than replaced
//! (`packages/fig/src/node-change/interactions/merge.ts`).

use crate::model::{NodeChange, PrototypeInteraction};

/// Whether a claim only changes links of the interaction it names (`isLinkChange`).
fn changes_links(claim: &PrototypeInteraction) -> bool {
    claim
        .event
        .as_ref()
        .is_none_or(|event| event.interaction_type.is_none())
}

fn change(interaction: &mut PrototypeInteraction, claim: &PrototypeInteraction) {
    let actions = interaction.actions.iter_mut().flatten();
    for (action, changed) in actions.zip(claim.actions.iter().flatten()) {
        action.overlay(changed.clone());
    }
}

/// Makes a claim's interactions the ones it leaves the layer: each replaced, changed, or removed by
/// its id where it is, and new ones after the rest, without a change to one the layer does not have
/// (`mergedInteractionRecords`).
pub fn merge(base: &NodeChange, patch: &mut NodeChange) {
    let Some(claims) = patch.prototype_interactions() else {
        return;
    };
    let mut merged = base.prototype_interactions().cloned().unwrap_or_default();
    for claim in claims {
        let removed = claim.is_deleted == Some(true);
        let at = claim.id.as_ref().and_then(|id| {
            merged
                .iter()
                .position(|existing| existing.id.as_ref() == Some(id))
        });
        match (at, removed) {
            (Some(at), true) => _ = merged.remove(at),
            (Some(at), false) if changes_links(claim) => change(&mut merged[at], claim),
            (Some(at), false) => merged[at] = claim.clone(),
            (None, false) if !changes_links(claim) => merged.push(claim.clone()),
            (None, _) => {}
        }
    }
    patch.set_prototype_interactions(Some(merged));
}
