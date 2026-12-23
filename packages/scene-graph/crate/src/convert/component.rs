//! What a record says about components: the properties it defines, binds, and assigns, the
//! variant it is, and how it is published.

use open_pencil_fig::model::{
    ComponentPropAssignment, ComponentPropDef, ComponentPropNodeField, ComponentPropType,
    ComponentPropValue, GUID, NodeChange, SlotPropConfig,
};
use serde::ser::SerializeMap;
use serde::{Serialize, Serializer};

use super::Kind;
use crate::records::{id_of, modes_set};
use crate::variables::Id;

/// Text by key, in the order the keys were first set, as a JavaScript object keeps them.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct Entries(pub Vec<(String, String)>);

impl Serialize for Entries {
    fn serialize<S: Serializer>(&self, serializer: S) -> Result<S::Ok, S::Error> {
        let mut map = serializer.serialize_map(Some(self.0.len()))?;
        for (key, value) in &self.0 {
            map.serialize_entry(key, value)?;
        }
        map.end()
    }
}

impl FromIterator<(String, String)> for Entries {
    fn from_iter<T: IntoIterator<Item = (String, String)>>(entries: T) -> Self {
        let mut kept: Vec<(String, String)> = Vec::new();
        for (key, value) in entries {
            match kept.iter_mut().find(|(held, _)| *held == key) {
                Some(entry) => entry.1 = value,
                None => kept.push((key, value)),
            }
        }
        Self(kept)
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SlotSettings {
    pub allow_preferred_values_only: bool,
    pub display_empty_by_default: bool,
    pub stretch_child_on_insert: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub min_children: Option<u32>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub max_children: Option<u32>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PropertyDefinition {
    pub id: Id,
    pub name: String,
    pub r#type: &'static str,
    pub default_value: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub variant_options: Option<Vec<String>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub preferred_values: Option<Vec<String>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub description: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub slot_settings: Option<SlotSettings>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PropertyReference {
    pub property_id: Id,
    pub field: &'static str,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct VariantSpec {
    pub prop_def_id: Id,
    pub value: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SymbolLink {
    pub uri: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub display_name: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub display_text: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Component {
    pub component_property_definitions: Vec<PropertyDefinition>,
    pub component_property_references: Vec<PropertyReference>,
    pub component_property_assignments: Entries,
    pub component_property_values: Entries,
    pub variant_prop_specs: Vec<VariantSpec>,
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

/// An id, or `None` for the unset GUID, which many layers share and names none.
pub(super) fn set_id(guid: Option<&GUID>) -> Option<Id> {
    guid.filter(|guid| guid.session_id != u32::MAX || guid.local_id != u32::MAX)
        .map(id_of)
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
    if let Some(guid) = value
        .symbol_id_value
        .as_ref()
        .and_then(|symbol| symbol.guid.as_ref())
    {
        return id_of(guid);
    }
    if let Some(flag) = value.bool_value {
        return flag.to_string();
    }
    if let Some(text) = &value.text_value {
        return text.clone();
    }
    value
        .text_data_value
        .as_ref()
        .and_then(|text| text.characters.clone())
        .unwrap_or_default()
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
        Some(ComponentPropType::Bool) => "BOOLEAN",
        Some(ComponentPropType::Text) => "TEXT",
        Some(ComponentPropType::InstanceSwap) => "INSTANCE_SWAP",
        Some(ComponentPropType::Slot) => "SLOT",
        _ => "VARIANT",
    };
    let preferred = saved.preferred_values.as_ref();
    let variant_options = if ty == "VARIANT" {
        preferred
            .and_then(|values| values.string_values.clone())
            .or_else(|| value_order(record, &name))
    } else {
        None
    };
    let preferred_values = preferred
        .filter(|_| matches!(ty, "INSTANCE_SWAP" | "SLOT"))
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
        default_value: value_text(saved.initial_value.as_deref()).unwrap_or_default(),
        variant_options,
        preferred_values,
        description: saved.description.clone().filter(|text| !text.is_empty()),
        slot_settings: saved
            .slot_prop_config
            .as_deref()
            .filter(|_| ty == "SLOT")
            .map(slot_settings),
    })
}

fn references(record: &NodeChange) -> Vec<PropertyReference> {
    let references = record.component_prop_refs().into_iter().flatten();
    references
        .filter(|reference| reference.is_deleted != Some(true))
        .filter_map(|reference| {
            let field = match reference.component_prop_node_field.as_ref()? {
                ComponentPropNodeField::Visible => "VISIBLE",
                ComponentPropNodeField::TextData => "TEXT",
                ComponentPropNodeField::OverriddenSymbolId => "INSTANCE_SWAP",
                ComponentPropNodeField::SlotContentId => "SLOT_CONTENT",
                _ => return None,
            };
            Some(PropertyReference {
                property_id: id_of(reference.def_id.as_ref()?),
                field,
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

impl Component {
    pub(super) fn of(record: &NodeChange, kind: Kind) -> Self {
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
            values.0,
            [("Size", "Small"), ("State", "Hover"), ("Path", "a=b")]
                .map(|(key, value)| (key.to_owned(), value.to_owned()))
        );
    }
}
