//! Variable maps merged layer by layer rather than replaced
//! (`packages/fig/src/node-change/variable/bindings.ts` and `variable/maps.ts`).

use crate::expand::TextAlias;
use crate::model::{
    GUID, NodeChange, VariableAnyValue, VariableData, VariableDataMap, VariableDataMapEntry,
    VariableDataType, VariableField, VariableID, VariableModeBySetMap, VariableModeBySetMapEntry,
    VariableResolvedDataType,
};

fn entries(map: Option<&VariableDataMap>) -> &[VariableDataMapEntry] {
    map.and_then(|map| map.entries.as_deref())
        .unwrap_or_default()
}

/// The field a binding binds, or `None` for one the file's schema does not name.
pub(super) fn field_of(entry: &VariableDataMapEntry) -> Option<&VariableField> {
    entry
        .variable_field
        .as_ref()
        .filter(|field| !matches!(field, VariableField::Unlisted(name) if name.is_empty()))
}

/// Whether a binding names a variable rather than clearing its field (`referencesVariable`).
pub(super) fn references_variable(entry: &VariableDataMapEntry) -> bool {
    matches!(
        entry
            .variable_data
            .as_deref()
            .and_then(|data| data.data_type.as_ref()),
        Some(VariableDataType::Alias | VariableDataType::Expression)
    )
}

/// Where a binding is kept: in a layer's parameter map or its legacy map, at an entry.
#[derive(Clone, Copy)]
pub struct Binding {
    pub parameters: bool,
    pub entry: usize,
}

/// Where a layer's variable bindings are kept: its legacy map's entries, then its parameter
/// map's, one per bound field, the later winning in the earlier one's place
/// (`variableConsumptionEntries`).
pub fn bindings(node: &NodeChange) -> Vec<Binding> {
    let mut unkeyed = Vec::new();
    let mut keyed: Vec<(&VariableField, Binding)> = Vec::new();
    let maps = [
        (false, node.variable_consumption_map()),
        (true, node.parameter_consumption_map()),
    ];
    for (parameters, map) in maps {
        for (entry, value) in entries(map).iter().enumerate() {
            let at = Binding { parameters, entry };
            match field_of(value) {
                Some(field) => match keyed.iter_mut().find(|(key, _)| *key == field) {
                    Some((_, existing)) => *existing = at,
                    None => keyed.push((field, at)),
                },
                None => unkeyed.push(at),
            }
        }
    }
    unkeyed.extend(keyed.into_iter().map(|(_, at)| at));
    unkeyed
}

/// A layer's variable bindings, as `bindings` finds them.
pub fn consumption(node: &NodeChange) -> Vec<&VariableDataMapEntry> {
    bindings(node)
        .into_iter()
        .map(|Binding { parameters, entry }| {
            let map = if parameters {
                node.parameter_consumption_map()
            } else {
                node.variable_consumption_map()
            };
            &entries(map)[entry]
        })
        .collect()
}

/// The parameter map a layer leaves on what it lands on: the bindings below it with its own
/// over them, field by field, or `None` when it binds nothing (`mergeVariableConsumptionMaps`).
pub fn merge_consumption(base: &NodeChange, patch: &NodeChange) -> Option<VariableDataMap> {
    let incoming = consumption(patch);
    if incoming.is_empty() {
        return None;
    }
    let mut merged: Vec<VariableDataMapEntry> = Vec::new();
    for entry in consumption(base).into_iter().chain(incoming) {
        let existing = field_of(entry).and_then(|field| {
            merged
                .iter()
                .position(|previous| field_of(previous) == Some(field))
        });
        match existing {
            Some(at) => merged[at] = entry.clone(),
            None => merged.push(entry.clone()),
        }
    }
    Some(VariableDataMap {
        entries: Some(merged),
    })
}

/// The bindings a swapped layer set itself: those it did not copy from the component it replaced.
pub fn own_consumption(
    record: &NodeChange,
    replaced: Option<&NodeChange>,
) -> Vec<VariableDataMapEntry> {
    let copied = replaced.map(consumption).unwrap_or_default();
    consumption(record)
        .into_iter()
        .filter(|entry| !copied.contains(entry))
        .cloned()
        .collect()
}

pub fn drop_replaced_consumption(record: &mut NodeChange, replaced: &NodeChange) {
    let own = own_consumption(record, Some(replaced));
    record.set_variable_consumption_map(None);
    record.set_parameter_consumption_map(
        (!own.is_empty()).then_some(VariableDataMap { entries: Some(own) }),
    );
}

/// Leaves the fallback and source property reference intact. The occurrence's parameter alone
/// becomes a string binding, whose value the scene graph reads in the placement's variable mode.
pub(super) fn bind_text_alias(node: &mut NodeChange, alias: TextAlias) {
    let Some(entries) = node
        .parameter_consumption_map_mut()
        .and_then(|map| map.entries.as_mut())
    else {
        return;
    };
    for entry in entries {
        if entry.variable_field != Some(VariableField::TextData) {
            continue;
        }
        let definition = entry
            .variable_data
            .as_deref()
            .and_then(|data| data.value.as_deref())
            .and_then(|value| value.prop_ref_value.as_deref())
            .and_then(|reference| reference.def_id.as_ref());
        if definition.is_none_or(|definition| definition.packed() != alias.definition) {
            continue;
        }
        entry.variable_data = Some(Box::new(VariableData {
            data_type: Some(VariableDataType::Alias),
            resolved_data_type: Some(VariableResolvedDataType::String),
            value: Some(Box::new(VariableAnyValue {
                alias: Some(Box::new(VariableID {
                    guid: Some(GUID::unpacked(alias.variable)),
                    asset_ref: None,
                })),
                ..VariableAnyValue::default()
            })),
        }));
    }
}

/// The mode map a claim leaves: the modes below it with its own over them per collection, a
/// claim without a mode clearing its collection, and entries naming no local collection kept
/// after the rest (`mergeVariableModeMaps`).
pub fn merge_modes(base: &NodeChange, patch: &NodeChange) -> Option<VariableModeBySetMap> {
    let incoming = patch.variable_mode_by_set_map()?;
    let listed = |map: Option<&VariableModeBySetMap>| {
        map.and_then(|map| map.entries.clone()).unwrap_or_default()
    };
    let mut unresolved: Vec<VariableModeBySetMapEntry> = Vec::new();
    let mut by_collection: Vec<(GUID, VariableModeBySetMapEntry)> = Vec::new();
    let all = listed(base.variable_mode_by_set_map())
        .into_iter()
        .chain(listed(Some(incoming)));
    for entry in all {
        let Some(collection) = entry
            .variable_set_id
            .as_ref()
            .and_then(|set| set.guid.clone())
        else {
            unresolved.push(entry);
            continue;
        };
        let at = by_collection.iter().position(|(key, _)| *key == collection);
        match (at, entry.variable_mode_id.is_some()) {
            (Some(at), true) => by_collection[at].1 = entry,
            (None, true) => by_collection.push((collection, entry)),
            (Some(at), false) => _ = by_collection.remove(at),
            (None, false) => {}
        }
    }
    let mut merged: Vec<VariableModeBySetMapEntry> =
        by_collection.into_iter().map(|(_, entry)| entry).collect();
    merged.extend(unresolved);
    Some(VariableModeBySetMap {
        entries: Some(merged),
    })
}

fn mode_entries(record: &NodeChange) -> &[VariableModeBySetMapEntry] {
    record
        .variable_mode_by_set_map()
        .and_then(|map| map.entries.as_deref())
        .unwrap_or_default()
}

pub fn keep_own_modes(
    record: &mut NodeChange,
    replaced: Option<&NodeChange>,
    below: &NodeChange,
    claim: bool,
) {
    let copied = replaced.map(mode_entries).unwrap_or_default();
    let own: Vec<VariableModeBySetMapEntry> = mode_entries(record)
        .iter()
        .filter(|entry| !copied.contains(entry))
        .cloned()
        .collect();
    let own = (!own.is_empty()).then_some(VariableModeBySetMap { entries: Some(own) });
    let kept = match own {
        Some(own) if !claim => {
            let mut patch = NodeChange::default();
            patch.set_variable_mode_by_set_map(Some(own));
            merge_modes(below, &patch)
        }
        own => own,
    };
    record.set_variable_mode_by_set_map(kept);
}
