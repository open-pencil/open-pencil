//! References to library variables, collections, and styles, which name a record by its key and
//! version rather than its GUID. The reader gives each the GUID of the record it names
//! (`document/bindings/references.ts` and `document/resource-reference.ts` in `packages/fig/src/`),
//! and looks styles up the same way (`node-change/style/lookup.ts`).

use std::collections::HashMap;
use std::sync::Arc;

use super::{maps, records};
use crate::index::{Index, RecordId};
use crate::model::{
    AssetRef, ComponentPropAssignment, GUID, NodeChange, NodeValue, VariableData, VariableDataType,
    VariableID, VariableResolvedDataType,
};

/// How deeply a variable expression may nest (`MAX_EXPRESSION_DEPTH`).
const MAX_EXPRESSION_DEPTH: u32 = 64;

/// A key's versions (empty for none), with the first record and whether it is shared.
type Versions<'a> = Vec<(&'a [u8], RecordId, bool)>;

/// The records a file publishes under a library key.
pub struct Assets<'a> {
    /// Records by key, then by version; the reader refuses a version two records share.
    versions: HashMap<&'a [u8], Versions<'a>>,
    /// The last record with each key, and each key and version, as styles are looked up.
    by_key: HashMap<&'a [u8], RecordId>,
    by_key_version: HashMap<(&'a [u8], &'a [u8]), RecordId>,
}

impl<'a> Assets<'a> {
    pub fn new(index: &Index, message: &'a [u8]) -> Self {
        let mut assets = Assets {
            versions: HashMap::new(),
            by_key: HashMap::new(),
            by_key_version: HashMap::new(),
        };
        for (at, record) in index.records.iter_enumerated() {
            let Some(key) = record.key else {
                continue;
            };
            let key = &message[key.range()];
            let version = record.version.map(|version| &message[version.range()]);
            let versions = assets.versions.entry(key).or_default();
            let exact = version.unwrap_or_default();
            match versions.iter_mut().find(|(known, _, _)| *known == exact) {
                Some((_, _, shared)) => *shared = true,
                None => versions.push((exact, at, false)),
            }
            assets.by_key.insert(key, at);
            if let Some(version) = version {
                assets.by_key_version.insert((key, version), at);
            }
        }
        assets
    }

    /// The record an asset reference names, for a binding (`createResourceResolver`): its exact
    /// version, else the one without a version, else the only one.
    fn resolve(&self, asset: &AssetRef, first: bool) -> Option<RecordId> {
        let versions = self.versions.get(asset.key.as_deref()?.as_bytes())?;
        let version = asset.version.as_deref().unwrap_or_default().as_bytes();
        let found = if version.is_empty() && versions.len() == 1 {
            versions.first()
        } else {
            versions.iter().find(|(known, _, _)| *known == version)
        };
        found.and_then(|&(_, record, shared)| (first || !shared).then_some(record))
    }

    /// The record a style reference names by key (`referencedStyle`): its exact version, else the
    /// last record with its key.
    pub fn style(&self, asset: &AssetRef) -> Option<RecordId> {
        let key = asset.key.as_deref()?.as_bytes();
        let version = asset
            .version
            .as_deref()
            .filter(|version| !version.is_empty());
        version
            .and_then(|version| self.by_key_version.get(&(key, version.as_bytes())))
            .or_else(|| self.by_key.get(key))
            .copied()
    }
}

/// Only empty or absent literals can defer to an assigned text alias. Nonempty text is an
/// authored edit (`assignedTextAlias` in `instance-overrides/bindings/properties.ts`).
pub(crate) fn assigned_text_alias(
    assignment: &mut ComponentPropAssignment,
) -> Option<&mut VariableID> {
    if let Some(value) = assignment.value.as_deref()
        && (value.bool_value.is_some()
            || value.guid_value.is_some()
            || value
                .text_value
                .as_deref()
                .and_then(|text| text.characters.as_ref())
                .is_some_and(|text| !text.is_empty()))
    {
        return None;
    }
    let data = assignment.var_value.as_deref_mut()?;
    if data.data_type != Some(VariableDataType::Alias)
        || data.resolved_data_type != Some(VariableResolvedDataType::TextData)
    {
        return None;
    }
    data.value.as_deref_mut()?.alias.as_deref_mut()
}

/// What resolving references reads: the file's published records and its index.
pub struct Resolver<'r, 'a> {
    pub assets: &'r Assets<'a>,
    pub index: &'r Index,
}

impl Resolver<'_, '_> {
    /// Gives a reference without a GUID the GUID of the record its asset reference names.
    fn give(&self, guid: &mut Option<GUID>, asset: Option<&AssetRef>) {
        if guid.is_some() {
            return;
        }
        if let Some(record) = asset.and_then(|asset| self.assets.resolve(asset, false)) {
            *guid = Some(GUID::unpacked(self.index.records[record].guid));
        }
    }

    /// The GUID a property alias names. An explicit GUID wins; of publications with the
    /// same key and version the TypeScript assignment normalizer takes the first.
    pub(crate) fn text_alias_guid(&self, alias: &VariableID) -> Option<GUID> {
        alias.guid.clone().or_else(|| {
            let record = self.assets.resolve(alias.asset_ref.as_deref()?, true)?;
            Some(GUID::unpacked(self.index.records[record].guid))
        })
    }

    pub(super) fn assignments(&self, assignments: &mut [ComponentPropAssignment]) {
        for assignment in assignments {
            if let Some(alias) = assigned_text_alias(assignment)
                && alias.guid.is_none()
            {
                alias.guid = self.text_alias_guid(alias);
            }
        }
    }

    /// A typed binding's own alias.
    fn alias(&self, data: Option<&mut VariableData>) {
        let alias = data
            .and_then(|data| data.value.as_deref_mut())
            .and_then(|value| value.alias.as_deref_mut());
        if let Some(alias) = alias {
            self.give(&mut alias.guid, alias.asset_ref.as_deref());
        }
    }

    /// The aliases of a variable binding, its own and those of an expression's arguments
    /// (`visitVariableReferences`).
    fn aliases(&self, data: &mut VariableData, depth: u32) {
        if depth > MAX_EXPRESSION_DEPTH {
            return;
        }
        let Some(value) = data.value.as_deref_mut() else {
            return;
        };
        if let Some(alias) = value.alias.as_deref_mut() {
            self.give(&mut alias.guid, alias.asset_ref.as_deref());
        }
        let arguments = value
            .expression_value
            .as_deref_mut()
            .and_then(|expression| expression.expression_arguments.as_mut());
        for argument in arguments.into_iter().flatten() {
            self.aliases(argument, depth + 1);
        }
    }

    /// Gives every library reference a record holds, in its own fields and in its text's ranges,
    /// its vector's regions, and its overrides, the GUID of the record it names, where the file
    /// has it (`createRecordNormalizer`).
    pub fn resolve(&self, node: &mut NodeChange) {
        if let Some(assignments) = node.component_prop_assignments_mut() {
            self.assignments(assignments);
        }
        for maps::Binding { parameters, entry } in maps::bindings(node) {
            let map = if parameters {
                node.parameter_consumption_map_mut()
            } else {
                node.variable_consumption_map_mut()
            };
            let data = map
                .and_then(|map| map.entries.as_mut())
                .and_then(|entries| entries.get_mut(entry))
                .and_then(|entry| entry.variable_data.as_deref_mut());
            if let Some(data) = data {
                self.aliases(data, 0);
            }
        }
        for value in node.values_mut() {
            match value {
                NodeValue::FillPaints(paints) | NodeValue::StrokePaints(paints) => {
                    for paint in Arc::make_mut(paints) {
                        self.alias(paint.color_var.as_deref_mut());
                    }
                }
                // An effect's fields that bind its properties to variables (`effectVariableAliases`).
                NodeValue::Effects(effects) => {
                    for effect in Arc::make_mut(effects) {
                        self.alias(effect.color_var.as_deref_mut());
                        self.alias(effect.radius_var.as_deref_mut());
                        self.alias(effect.spread_var.as_deref_mut());
                        self.alias(effect.x_var.as_deref_mut());
                        self.alias(effect.y_var.as_deref_mut());
                    }
                }
                // Transitions' and layer animations' timing (`motionVariableAliases`).
                NodeValue::PrototypeInteractions(interactions)
                | NodeValue::ObjectAnimations(interactions) => {
                    for interaction in Arc::make_mut(interactions) {
                        if let Some(event) = interaction.event.as_deref_mut() {
                            self.alias(event.transition_timeout_var.as_deref_mut());
                        }
                        for action in interaction.actions.iter_mut().flatten() {
                            self.alias(action.transition_duration_var.as_deref_mut());
                            self.alias(action.easing_var.as_deref_mut());
                        }
                    }
                }
                NodeValue::VariableModeBySetMap(map) => {
                    for entry in Arc::make_mut(map).entries.iter_mut().flatten() {
                        if let Some(set) = entry.variable_set_id.as_deref_mut() {
                            self.give(&mut set.guid, set.asset_ref.as_deref());
                        }
                    }
                }
                NodeValue::StyleIdForFill(style)
                | NodeValue::StyleIdForStrokeFill(style)
                | NodeValue::StyleIdForText(style)
                | NodeValue::StyleIdForEffect(style)
                | NodeValue::StyleIdForGrid(style) => {
                    let style = Arc::make_mut(style);
                    self.give(&mut style.guid, style.asset_ref.as_deref());
                }
                _ => {}
            }
        }
        for entry in records::nested(node) {
            self.resolve(entry);
        }
    }
}
