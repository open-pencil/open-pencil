//! An instance's claims on its layers' plugin data, merged entry by entry rather than replaced
//! (`claimedPluginRecords` in `packages/fig/src/node-change/plugin-data.ts`).

use crate::model::{NodeChange, PluginData};

fn names_same(one: &PluginData, other: &PluginData) -> bool {
    one.plugin_id == other.plugin_id && one.key == other.key
}

/// Makes a claim's entries the ones it leaves the layer: each entry it names replaced where it
/// was, or removed where the claim gives it an empty value, and new ones after the rest.
pub fn merge(base: &NodeChange, patch: &mut NodeChange) {
    let Some(claims) = patch.plugin_data() else {
        return;
    };
    let mut merged: Vec<PluginData> = Vec::new();
    let mut add = |entry: &PluginData| {
        if entry.value.as_deref() != Some("") {
            merged.push(entry.clone());
        }
    };
    let earlier = base.plugin_data().map_or(&[][..], Vec::as_slice);
    for (at, entry) in earlier.iter().enumerate() {
        if !claims.iter().any(|claim| names_same(claim, entry)) {
            add(entry);
        } else if !earlier[..at].iter().any(|before| names_same(before, entry)) {
            claims
                .iter()
                .filter(|claim| names_same(claim, entry))
                .for_each(&mut add);
        }
    }
    claims
        .iter()
        .filter(|claim| !earlier.iter().any(|entry| names_same(claim, entry)))
        .for_each(&mut add);
    patch.set_plugin_data(Some(merged));
}
