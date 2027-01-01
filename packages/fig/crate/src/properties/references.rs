//! References to library variables, collections, and styles, which name a record by its key and
//! version rather than its GUID. The reader gives each the GUID of the record it names
//! (`document/bindings/references.ts` and `document/resource-reference.ts` in `packages/fig/src/`),
//! and looks styles up the same way (`node-change/style/lookup.ts`).

use std::collections::HashMap;
use std::sync::Arc;

use super::{component_properties, maps};
use crate::index::{Index, RecordId};
use crate::model::{
    AssetRef, GUID, NodeChange, NodeValue, PrototypeAction, VariableData, unshared,
};

/// How deeply a variable expression may nest (`MAX_EXPRESSION_DEPTH`).
const MAX_EXPRESSION_DEPTH: u32 = 64;

/// The records with one library key.
struct Published {
    versions: Vec<Version>,
    /// The last record with the key, as a style without its version is looked up.
    last: RecordId,
}

/// The records with one library key and version, which is empty for none.
struct Version {
    version: Box<[u8]>,
    /// The first record with it, which a reference means: records sharing a key and version are
    /// one library asset.
    first: RecordId,
    /// The last record with it, as styles are looked up.
    last: RecordId,
}

/// Whether a reference names a version; an empty one is none.
fn is_versioned(asset: &AssetRef) -> bool {
    let version = asset.version.as_deref();
    version.is_some_and(|version| !version.is_empty())
}

/// The records a file publishes under a library key.
pub struct Assets(HashMap<Box<[u8]>, Published>);

impl Assets {
    pub fn new(index: &Index, message: &[u8]) -> Self {
        let mut assets: HashMap<Box<[u8]>, Published> = HashMap::new();
        for (at, record) in index.records.iter_enumerated() {
            let Some(key) = record.key else {
                continue;
            };
            let version = record.version.map(|version| &message[version.range()]);
            let version = version.unwrap_or_default();
            let published = assets
                .entry(message[key.range()].into())
                .or_insert_with(|| Published {
                    versions: Vec::new(),
                    last: at,
                });
            published.last = at;
            match published
                .versions
                .iter_mut()
                .find(|known| *known.version == *version)
            {
                Some(known) => known.last = at,
                None => published.versions.push(Version {
                    version: version.into(),
                    first: at,
                    last: at,
                }),
            }
        }
        Self(assets)
    }

    /// The records an asset reference's key names, with those of its exact version if it has one.
    fn find(&self, asset: &AssetRef) -> Option<(&Published, Option<&Version>)> {
        let published = self.0.get(asset.key.as_deref()?.as_bytes())?;
        let version = asset.version.as_deref().unwrap_or_default().as_bytes();
        let exact = published
            .versions
            .iter()
            .find(|known| *known.version == *version);
        Some((published, exact))
    }

    /// The record an asset reference names (`createResourceResolver`): its exact version, else
    /// the one without a version, else the only version.
    pub fn resolve(&self, asset: &AssetRef) -> Option<RecordId> {
        let (published, exact) = self.find(asset)?;
        let only = match published.versions.as_slice() {
            [version] if !is_versioned(asset) => Some(version),
            _ => None,
        };
        exact.or(only).map(|version| version.first)
    }

    /// The record a style reference names by key (`referencedStyle`): its exact version, else the
    /// last record with its key.
    pub fn style(&self, asset: &AssetRef) -> Option<RecordId> {
        let (published, exact) = self.find(asset)?;
        let exact = exact.filter(|_| is_versioned(asset));
        Some(exact.map_or(published.last, |version| version.last))
    }
}

/// What resolving references reads: the file's published records and its index.
pub struct Resolver<'r> {
    pub assets: &'r Assets,
    pub index: &'r Index,
}

/// Whether a binding's own alias names its variable by library key alone.
fn is_unresolved(data: Option<&VariableData>) -> bool {
    let value = data.and_then(|data| data.value.as_deref());
    let alias = value.and_then(|value| value.alias.as_deref());
    alias.is_some_and(|alias| alias.guid.is_none() && alias.asset_ref.is_some())
}

/// Whether a binding, or an argument of its expression, names a variable by library key alone.
fn names_key(data: &VariableData, depth: u32) -> bool {
    if depth > MAX_EXPRESSION_DEPTH {
        return false;
    }
    let value = data.value.as_deref();
    let expression = value.and_then(|value| value.expression_value.as_deref());
    let arguments = expression.and_then(|expression| expression.expression_arguments.as_ref());
    is_unresolved(Some(data))
        || arguments
            .into_iter()
            .flatten()
            .any(|argument| names_key(argument, depth + 1))
}

impl Resolver<'_> {
    /// Gives a reference without a GUID the GUID of the record its asset reference names.
    fn give(&self, guid: &mut Option<GUID>, asset: Option<&AssetRef>) {
        if guid.is_some() {
            return;
        }
        if let Some(record) = asset.and_then(|asset| self.assets.resolve(asset)) {
            *guid = Some(GUID::unpacked(self.index.records[record].guid));
        }
    }

    /// A typed binding's own alias.
    fn alias(&self, data: &mut Option<Arc<VariableData>>) {
        if !is_unresolved(data.as_deref()) {
            return;
        }
        let alias = unshared(data)
            .and_then(|data| unshared(&mut data.value))
            .and_then(|value| unshared(&mut value.alias));
        if let Some(alias) = alias {
            self.give(&mut alias.guid, alias.asset_ref.as_deref());
        }
    }

    /// The aliases of a variable binding, its own and those of an expression's arguments
    /// (`visitVariableReferences`).
    fn aliases(&self, data: &mut VariableData, depth: u32) {
        if !names_key(data, depth) {
            return;
        }
        let Some(value) = unshared(&mut data.value) else {
            return;
        };
        if let Some(alias) = unshared(&mut value.alias) {
            self.give(&mut alias.guid, alias.asset_ref.as_deref());
        }
        let arguments = unshared(&mut value.expression_value)
            .and_then(|expression| expression.expression_arguments.as_mut());
        for argument in arguments.into_iter().flatten() {
            self.aliases(argument, depth + 1);
        }
    }

    /// What an action's times follow, the variable it sets, and those its value and conditions
    /// read, inside conditions too (`partAliases`).
    fn action(&self, action: &mut PrototypeAction) {
        self.alias(&mut action.transition_duration_var);
        self.alias(&mut action.easing_var);
        if let Some(target) =
            unshared(&mut action.target_variable).and_then(|target| unshared(&mut target.id))
        {
            self.give(&mut target.guid, target.asset_ref.as_deref());
        }
        if let Some(data) = unshared(&mut action.target_variable_data) {
            self.aliases(data, 0);
        }
        for block in action.conditional_actions.iter_mut().flatten() {
            if let Some(condition) = unshared(&mut block.condition) {
                self.aliases(condition, 0);
            }
            for action in block.actions.iter_mut().flatten() {
                self.action(action);
            }
        }
    }

    /// Gives every library reference a record holds, in its own fields and in its text's ranges,
    /// its vector's regions, and its overrides, the GUID of the record it names, where the file
    /// has it (`createRecordNormalizer`). Changing a value copies it where another record holds it
    /// too, so only one that names a record by key alone is touched.
    pub fn resolve(&self, node: &mut NodeChange) {
        for at in maps::bindings(node) {
            let held = maps::binding(node, at).variable_data.as_deref();
            if !held.is_some_and(|data| names_key(data, 0)) {
                continue;
            }
            let maps::Binding { parameters, entry } = at;
            let map = if parameters {
                node.parameter_consumption_map_mut()
            } else {
                node.variable_consumption_map_mut()
            };
            let data = map
                .and_then(|map| map.entries.as_mut())
                .and_then(|entries| entries.get_mut(entry))
                .and_then(|entry| unshared(&mut entry.variable_data));
            if let Some(data) = data {
                self.aliases(data, 0);
            }
        }
        for value in node.values_mut() {
            match value {
                NodeValue::FillPaints(paints) | NodeValue::StrokePaints(paints)
                    if paints
                        .iter()
                        .any(|paint| is_unresolved(paint.color_var.as_deref())) =>
                {
                    for paint in Arc::make_mut(paints) {
                        self.alias(&mut paint.color_var);
                    }
                }
                // An effect's fields that bind its properties to variables (`effectVariableAliases`).
                NodeValue::Effects(effects)
                    if effects.iter().any(|effect| {
                        let bound = [
                            &effect.color_var,
                            &effect.radius_var,
                            &effect.spread_var,
                            &effect.x_var,
                            &effect.y_var,
                        ];
                        bound.into_iter().any(|data| is_unresolved(data.as_deref()))
                    }) =>
                {
                    for effect in Arc::make_mut(effects) {
                        self.alias(&mut effect.color_var);
                        self.alias(&mut effect.radius_var);
                        self.alias(&mut effect.spread_var);
                        self.alias(&mut effect.x_var);
                        self.alias(&mut effect.y_var);
                    }
                }
                // Interactions and layer animations (`motionVariableAliases`).
                NodeValue::PrototypeInteractions(interactions)
                | NodeValue::ObjectAnimations(interactions) => {
                    for interaction in Arc::make_mut(interactions) {
                        if let Some(event) = unshared(&mut interaction.event) {
                            self.alias(&mut event.transition_timeout_var);
                        }
                        for action in interaction.actions.iter_mut().flatten() {
                            self.action(action);
                        }
                    }
                }
                NodeValue::VariableModeBySetMap(map)
                    if map.entries.iter().flatten().any(|entry| {
                        let set = entry.variable_set_id.as_deref();
                        set.is_some_and(|set| set.guid.is_none() && set.asset_ref.is_some())
                    }) =>
                {
                    for entry in Arc::make_mut(map).entries.iter_mut().flatten() {
                        if let Some(set) = unshared(&mut entry.variable_set_id) {
                            self.give(&mut set.guid, set.asset_ref.as_deref());
                        }
                    }
                }
                NodeValue::StyleIdForFill(style)
                | NodeValue::StyleIdForStrokeFill(style)
                | NodeValue::StyleIdForText(style)
                | NodeValue::StyleIdForEffect(style)
                | NodeValue::StyleIdForGrid(style)
                    if style.guid.is_none() =>
                {
                    let style = Arc::make_mut(style);
                    self.give(&mut style.guid, style.asset_ref.as_deref());
                }
                _ => {}
            }
        }
        for entry in component_properties::nested(node) {
            self.resolve(entry);
        }
    }
}
