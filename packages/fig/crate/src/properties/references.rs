//! References to library variables, collections, and styles, which name a record by its key and
//! version rather than its GUID. The reader gives each the GUID of the record it names
//! (`document/bindings/references.ts` and `document/resource-reference.ts` in `packages/fig/src/`),
//! and looks styles up the same way (`node-change/style/lookup.ts`).

use std::collections::HashMap;
use std::sync::Arc;

use super::{component_properties, maps};
use crate::index::{Index, RecordId};
use crate::model::{AssetRef, GUID, NodeChange, NodeValue, PrototypeAction, VariableData};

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

    /// What an action's times follow, the variable it sets, and those its value and conditions
    /// read, inside conditions too (`partAliases`).
    fn action(&self, action: &mut PrototypeAction) {
        self.alias(action.transition_duration_var.as_deref_mut());
        self.alias(action.easing_var.as_deref_mut());
        if let Some(target) = action
            .target_variable
            .as_deref_mut()
            .and_then(|target| target.id.as_deref_mut())
        {
            self.give(&mut target.guid, target.asset_ref.as_deref());
        }
        if let Some(data) = action.target_variable_data.as_deref_mut() {
            self.aliases(data, 0);
        }
        for block in action.conditional_actions.iter_mut().flatten() {
            if let Some(condition) = block.condition.as_deref_mut() {
                self.aliases(condition, 0);
            }
            for action in block.actions.iter_mut().flatten() {
                self.action(action);
            }
        }
    }

    /// Gives every library reference a record holds, in its own fields and in its text's ranges,
    /// its vector's regions, and its overrides, the GUID of the record it names, where the file
    /// has it (`createRecordNormalizer`).
    pub fn resolve(&self, node: &mut NodeChange) {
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
                // Interactions and layer animations (`motionVariableAliases`).
                NodeValue::PrototypeInteractions(interactions)
                | NodeValue::ObjectAnimations(interactions) => {
                    for interaction in Arc::make_mut(interactions) {
                        if let Some(event) = interaction.event.as_deref_mut() {
                            self.alias(event.transition_timeout_var.as_deref_mut());
                        }
                        for action in interaction.actions.iter_mut().flatten() {
                            self.action(action);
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
        for entry in component_properties::nested(node) {
            self.resolve(entry);
        }
    }
}
