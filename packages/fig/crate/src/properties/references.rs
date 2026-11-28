//! References to library variables, collections, and styles, which name a record by its key and
//! version rather than its GUID. The reader gives each the GUID of the record it names
//! (`document/bindings/references.ts` and `document/resource-reference.ts` in `packages/fig/src/`),
//! and looks styles up the same way (`node-change/style/lookup.ts`).

#![expect(
    clippy::cast_possible_truncation,
    reason = "positions and counts within a message, which `Index::build` keeps under 4 GiB"
)]

use std::collections::HashMap;

use super::{guid_value, maps, records};
use crate::index::Index;
use crate::model::{AssetRef, GUID, NodeChange, VariableData, VariableField};

/// How deeply a variable expression may nest (`MAX_EXPRESSION_DEPTH`).
const MAX_EXPRESSION_DEPTH: u32 = 64;

/// A key's records by version (empty for none): one record, or `None` where two share a version.
type Versions<'a> = Vec<(&'a [u8], Option<u32>)>;

/// The records a file publishes under a library key.
pub struct Assets<'a> {
    /// Records by key, then by version; the reader refuses a version two records share.
    versions: HashMap<&'a [u8], Versions<'a>>,
    /// The last record with each key, and each key and version, as styles are looked up.
    by_key: HashMap<&'a [u8], u32>,
    by_key_version: HashMap<(&'a [u8], &'a [u8]), u32>,
}

impl<'a> Assets<'a> {
    pub fn new(index: &Index, message: &'a [u8]) -> Self {
        let mut assets = Assets {
            versions: HashMap::new(),
            by_key: HashMap::new(),
            by_key_version: HashMap::new(),
        };
        for (at, record) in index.records.iter().enumerate() {
            let Some(key) = record.key else {
                continue;
            };
            let at = at as u32;
            let key = &message[key.range()];
            let version = record.version.map(|version| &message[version.range()]);
            let versions = assets.versions.entry(key).or_default();
            let exact = version.unwrap_or_default();
            match versions.iter_mut().find(|(known, _)| *known == exact) {
                Some((_, found)) if *found != Some(at) => *found = None,
                Some(_) => {}
                None => versions.push((exact, Some(at))),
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
    fn resolve(&self, asset: &AssetRef) -> Option<u32> {
        let versions = self.versions.get(asset.key.as_deref()?.as_bytes())?;
        let version = asset.version.as_deref().unwrap_or_default().as_bytes();
        let find = |wanted: &[u8]| {
            versions
                .iter()
                .find(|(known, _)| *known == wanted)
                .and_then(|(_, record)| *record)
        };
        if !version.is_empty() {
            return find(version);
        }
        let only = match versions.as_slice() {
            [(_, record)] => *record,
            _ => None,
        };
        find(b"").or(only)
    }

    /// The record a style reference names by key (`referencedStyle`): its exact version, else the
    /// last record with its key.
    pub fn style(&self, asset: &AssetRef) -> Option<u32> {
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
        if let Some(record) = asset.and_then(|asset| self.assets.resolve(asset)) {
            *guid = Some(guid_value(self.index.records[record as usize].guid));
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
        for (parameters, entry) in visible_bindings(node) {
            let map = if parameters {
                node.parameter_consumption_map.as_deref_mut()
            } else {
                node.variable_consumption_map.as_deref_mut()
            };
            let data = map
                .and_then(|map| map.entries.as_mut())
                .and_then(|entries| entries.get_mut(entry))
                .and_then(|entry| entry.variable_data.as_deref_mut());
            if let Some(data) = data {
                self.aliases(data, 0);
            }
        }
        for paint in node
            .fill_paints
            .iter_mut()
            .chain(node.stroke_paints.iter_mut())
            .flatten()
        {
            self.alias(paint.color_var.as_deref_mut());
        }
        // An effect's fields that bind its properties to variables (`effectVariableAliases`).
        for effect in node.effects.iter_mut().flatten() {
            self.alias(effect.color_var.as_deref_mut());
            self.alias(effect.radius_var.as_deref_mut());
            self.alias(effect.spread_var.as_deref_mut());
            self.alias(effect.x_var.as_deref_mut());
            self.alias(effect.y_var.as_deref_mut());
        }
        // Transitions' and layer animations' timing (`motionVariableAliases`).
        for interaction in node
            .prototype_interactions
            .iter_mut()
            .chain(node.object_animations.iter_mut())
            .flatten()
        {
            if let Some(event) = interaction.event.as_deref_mut() {
                self.alias(event.transition_timeout_var.as_deref_mut());
            }
            for action in interaction.actions.iter_mut().flatten() {
                self.alias(action.transition_duration_var.as_deref_mut());
                self.alias(action.easing_var.as_deref_mut());
            }
        }
        let modes = node
            .variable_mode_by_set_map
            .as_deref_mut()
            .and_then(|map| map.entries.as_mut());
        for entry in modes.into_iter().flatten() {
            if let Some(set) = entry.variable_set_id.as_deref_mut() {
                self.give(&mut set.guid, set.asset_ref.as_deref());
            }
        }
        for style in [
            node.style_id_for_fill.as_deref_mut(),
            node.style_id_for_stroke_fill.as_deref_mut(),
            node.style_id_for_text.as_deref_mut(),
            node.style_id_for_effect.as_deref_mut(),
            node.style_id_for_grid.as_deref_mut(),
        ]
        .into_iter()
        .flatten()
        {
            self.give(&mut style.guid, style.asset_ref.as_deref());
        }
        for entry in records::nested(node) {
            self.resolve(entry);
        }
    }
}

/// The bindings a record shows, as each one's map and entry: its legacy map's and parameter
/// map's entries, except one a later entry for the same field replaces
/// (`variableConsumptionEntries`).
fn visible_bindings(node: &NodeChange) -> Vec<(bool, usize)> {
    let mut unkeyed = Vec::new();
    let mut keyed: Vec<(&VariableField, (bool, usize))> = Vec::new();
    let maps = [
        (false, node.variable_consumption_map.as_deref()),
        (true, node.parameter_consumption_map.as_deref()),
    ];
    for (parameters, map) in maps {
        let entries = map
            .and_then(|map| map.entries.as_deref())
            .unwrap_or_default();
        for (entry, value) in entries.iter().enumerate() {
            let at = (parameters, entry);
            match maps::field_of(value) {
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
