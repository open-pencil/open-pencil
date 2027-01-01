//! What a record says about components: the properties it defines, binds, and assigns, the
//! variant it is, and how it is published.

use open_pencil_fig::model::{
    ComponentPropAssignment, ComponentPropDef, ComponentPropNodeField, ComponentPropType,
    ComponentPropValue, NodeChange, SlotPropConfig, VariableAnyValue,
};
use serde::Serialize;
use serde_with::skip_serializing_none;

use super::Kind;
use crate::records::{Entries, id_of, modes_set, set_id};
use crate::variables::Id;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "SCREAMING_SNAKE_CASE")]
pub enum PropertyKind {
    Boolean,
    Text,
    InstanceSwap,
    Slot,
    Variant,
}

/// What of a layer a component property sets.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "SCREAMING_SNAKE_CASE")]
pub enum PropertyField {
    Visible,
    Text,
    InstanceSwap,
    SlotContent,
}

#[skip_serializing_none]
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SlotSettings {
    pub allow_preferred_values_only: bool,
    pub display_empty_by_default: bool,
    pub stretch_child_on_insert: bool,
    pub min_children: Option<u32>,
    pub max_children: Option<u32>,
}

#[skip_serializing_none]
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PropertyDefinition {
    pub id: Id,
    pub name: String,
    pub r#type: PropertyKind,
    pub default_value: String,
    pub variant_options: Option<Vec<String>>,
    pub preferred_values: Option<Vec<String>>,
    pub description: Option<String>,
    pub slot_settings: Option<SlotSettings>,
}

#[skip_serializing_none]
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PropertyReference {
    pub property_id: Id,
    pub field: PropertyField,
    pub own_content: Option<OwnContent>,
}

/// What a variant's own layer shows where that is not its set's default.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct OwnContent {
    pub component_id: Id,
    /// The SHA-256 of the text or visibility, in hex.
    pub digest: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct VariantSpec {
    pub prop_def_id: Id,
    pub value: String,
}

#[skip_serializing_none]
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SymbolLink {
    pub uri: String,
    pub display_name: Option<String>,
    pub display_text: Option<String>,
}

/// What a layer's record says about component properties.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ComponentProperties {
    pub component_property_definitions: Vec<PropertyDefinition>,
    pub component_property_references: Vec<PropertyReference>,
    pub component_property_assignments: Entries,
    pub component_property_values: Entries,
    pub variant_prop_specs: Vec<VariantSpec>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Component {
    #[serde(flatten)]
    pub properties: ComponentProperties,
    pub component_key: Option<String>,
    pub source_library_key: Option<String>,
    pub publish_id: Option<Id>,
    pub override_key: Option<Id>,
    pub shared_symbol_version: Option<String>,
    pub published_version: Option<String>,
    pub is_publishable: bool,
    pub is_symbol_publishable: bool,
    pub is_exposed_instance: bool,
    pub symbol_description: String,
    pub symbol_links: Vec<SymbolLink>,
    pub variable_modes: Entries,
}

/// A property value as text, or `None` for a value of a kind the scene graph does not hold.
fn value_text(value: Option<&ComponentPropValue>) -> Option<String> {
    let value = value?;
    if let Some(flag) = value.bool_value {
        return Some(flag.to_string());
    }
    if let Some(text) = &value.text_value {
        return Some(text.characters.clone().unwrap_or_default());
    }
    value.guid_value.as_ref().map(id_of)
}

/// The value an assignment gives: its own, or the one Figma writes as variable data instead.
fn assigned_text(assignment: &ComponentPropAssignment) -> String {
    if let Some(text) = value_text(assignment.value.as_deref()) {
        return text;
    }
    let Some(value) = assignment
        .var_value
        .as_ref()
        .and_then(|data| data.value.as_ref())
    else {
        return String::new();
    };
    variable_text(value)
        .or_else(|| value.text_data_value.as_ref()?.characters.clone())
        .unwrap_or_default()
}

/// The value a property's variable data holds, as `value_text` reads the older form.
fn variable_text(value: &VariableAnyValue) -> Option<String> {
    let symbol = value.symbol_id_value.as_ref();
    if let Some(guid) = symbol.and_then(|symbol| symbol.guid.as_ref()) {
        return Some(id_of(guid));
    }
    if let Some(flag) = value.bool_value {
        return Some(flag.to_string());
    }
    value.text_value.clone()
}

/// A definition's default, or the one Figma writes as variable data instead
/// (`normalizeDefaults` in `packages/fig/src/document/property-records.ts`).
fn default_text(saved: &ComponentPropDef) -> Option<String> {
    if saved.initial_value.is_some() {
        return value_text(saved.initial_value.as_deref());
    }
    variable_text(saved.var_value.as_deref()?.value.as_deref()?)
}

fn slot_settings(config: &SlotPropConfig) -> SlotSettings {
    SlotSettings {
        allow_preferred_values_only: config.allow_preferred_values_only.unwrap_or(false),
        display_empty_by_default: config.display_by_default.unwrap_or(false),
        stretch_child_on_insert: config.stretch_child_on_insert.unwrap_or(false),
        min_children: config.min_children,
        max_children: config.max_children,
    }
}

/// The order a set keeps a variant property's values in when its definition leaves them out.
fn value_order(record: &NodeChange, property: &str) -> Option<Vec<String>> {
    record
        .state_group_property_value_orders()?
        .iter()
        .find(|order| order.property.as_deref() == Some(property))?
        .values
        .clone()
}

fn definition(record: &NodeChange, saved: &ComponentPropDef) -> Option<PropertyDefinition> {
    let id = id_of(saved.id.as_ref()?);
    let name = saved.name.clone().filter(|name| !name.is_empty())?;
    let ty = match saved.r#type {
        Some(ComponentPropType::Bool) => PropertyKind::Boolean,
        Some(ComponentPropType::Text) => PropertyKind::Text,
        Some(ComponentPropType::InstanceSwap) => PropertyKind::InstanceSwap,
        Some(ComponentPropType::Slot) => PropertyKind::Slot,
        _ => PropertyKind::Variant,
    };
    let preferred = saved.preferred_values.as_ref();
    let variant_options = if ty == PropertyKind::Variant {
        preferred
            .and_then(|values| values.string_values.clone())
            .or_else(|| value_order(record, &name))
    } else {
        None
    };
    let preferred_values = preferred
        .filter(|_| matches!(ty, PropertyKind::InstanceSwap | PropertyKind::Slot))
        .and_then(|values| values.instance_swap_values.as_ref())
        .map(|values| {
            values
                .iter()
                .filter_map(|value| value.key.clone())
                .collect()
        });
    Some(PropertyDefinition {
        id,
        name,
        r#type: ty,
        default_value: default_text(saved).unwrap_or_default(),
        variant_options,
        preferred_values,
        description: saved.description.clone().filter(|text| !text.is_empty()),
        slot_settings: saved
            .slot_prop_config
            .as_deref()
            .filter(|_| ty == PropertyKind::Slot)
            .map(slot_settings),
    })
}

fn references(record: &NodeChange) -> Vec<PropertyReference> {
    let references = record.component_prop_refs().into_iter().flatten();
    references
        .filter(|reference| reference.is_deleted != Some(true))
        .filter_map(|reference| {
            let field = match reference.component_prop_node_field.as_ref()? {
                ComponentPropNodeField::Visible => PropertyField::Visible,
                ComponentPropNodeField::TextData => PropertyField::Text,
                ComponentPropNodeField::OverriddenSymbolId => PropertyField::InstanceSwap,
                ComponentPropNodeField::SlotContentId => PropertyField::SlotContent,
                _ => return None,
            };
            Some(PropertyReference {
                property_id: id_of(reference.def_id.as_ref()?),
                field,
                own_content: None,
            })
        })
        .collect()
}

/// The values a variant's name gives its properties, as `Size=Large, State=Hover`.
fn named_values(name: &str) -> Entries {
    name.split(',')
        .filter_map(|part| part.split_once('='))
        .map(|(property, value)| (property.trim().to_owned(), value.trim().to_owned()))
        .collect()
}

impl ComponentProperties {
    pub(crate) fn of(record: &NodeChange, kind: Kind) -> Self {
        let definitions: Vec<PropertyDefinition> = record
            .component_prop_defs()
            .into_iter()
            .flatten()
            .filter_map(|saved| definition(record, saved))
            .collect();
        let specs: Vec<VariantSpec> = record
            .variant_prop_specs()
            .into_iter()
            .flatten()
            .filter_map(|spec| {
                Some(VariantSpec {
                    prop_def_id: id_of(spec.prop_def_id.as_ref()?),
                    value: spec.value.clone().unwrap_or_default(),
                })
            })
            .collect();
        let values = if specs.is_empty() || definitions.is_empty() {
            record
                .name()
                .map(|name| named_values(name))
                .unwrap_or_default()
        } else {
            // Of definitions sharing an id, the last names it.
            let name_of = |spec: &VariantSpec| {
                definitions
                    .iter()
                    .rfind(|definition| definition.id == spec.prop_def_id)
                    .map_or_else(
                        || spec.prop_def_id.clone(),
                        |definition| definition.name.clone(),
                    )
            };
            specs
                .iter()
                .map(|spec| (name_of(spec), spec.value.clone()))
                .collect()
        };
        Self {
            component_property_references: references(record),
            component_property_assignments: record
                .component_prop_assignments()
                .into_iter()
                .flatten()
                .filter_map(|assignment| {
                    Some((
                        id_of(assignment.def_id.as_ref()?),
                        assigned_text(assignment),
                    ))
                })
                .collect(),
            component_property_values: values,
            variant_prop_specs: specs,
            component_property_definitions: if kind == Kind::Instance {
                Vec::new()
            } else {
                definitions
            },
        }
    }
}

impl Component {
    pub(super) fn of(record: &NodeChange, kind: Kind) -> Self {
        Self {
            properties: ComponentProperties::of(record, kind),
            component_key: record.component_key().cloned(),
            source_library_key: record.source_library_key().cloned(),
            publish_id: set_id(record.publish_id()),
            override_key: set_id(record.override_key()),
            shared_symbol_version: record.shared_symbol_version().cloned(),
            published_version: record.published_version().cloned(),
            is_publishable: record.is_publishable().unwrap_or(false),
            is_symbol_publishable: record.is_symbol_publishable().unwrap_or(false),
            is_exposed_instance: record.props_are_bubbled().unwrap_or(false),
            symbol_description: record.symbol_description().cloned().unwrap_or_default(),
            symbol_links: record
                .symbol_links()
                .into_iter()
                .flatten()
                .filter_map(|link| {
                    Some(SymbolLink {
                        uri: link.uri.clone()?,
                        display_name: link.display_name.clone(),
                        display_text: link.display_text.clone(),
                    })
                })
                .collect(),
            variable_modes: modes_set(record).unwrap_or_default().into_iter().collect(),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_a_variants_values_from_its_name() {
        let values = named_values("Size=Large, State = Hover , Icon, Size=Small, Path=a=b");
        assert_eq!(
            values.into_iter().collect::<Vec<_>>(),
            [("Size", "Small"), ("State", "Hover"), ("Path", "a=b")]
                .map(|(key, value)| (key.to_owned(), value.to_owned()))
        );
    }
}
