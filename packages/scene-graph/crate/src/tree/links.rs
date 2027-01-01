//! The component properties each layer defines, binds, and assigns, once every layer is known:
//! a variant's copies of its set's properties stand for the set's
//! (`packages/fig/src/document/component/links.ts`), and its values are named by them
//! (`resolveVariantPropertyValues` in `values.ts`).

use std::collections::HashMap;

use indexmap::IndexMap;
use open_pencil_fig::index::NO_GUID;
use open_pencil_fig::model::{GUID, NodeChange};
use serde::Serialize;
use sha2::{Digest, Sha256};
use typed_index_collections::TiVec;

use super::{LayerId, LayerRecords, Source, Tree};
use crate::convert::{
    BoundFields, ComponentProperties, Kind, OwnContent, PropertyDefinition, PropertyField,
    PropertyReference,
};
use crate::records::{Entries, id_of};
use crate::variables::Id;

/// What a layer says about component properties.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Links {
    /// What kind of layer it is, or `None` for a record that makes none.
    pub node_type: Option<Kind>,
    pub component_property_definitions: Vec<PropertyDefinition>,
    pub component_property_references: Vec<PropertyReference>,
    pub component_property_assignments: Entries,
    pub component_property_values: Entries,
    /// A variant's copies of its set's properties, in its record's order.
    #[serde(skip)]
    pub property_copies: Vec<PropertyCopy>,
}

/// A variant's copy of one of its set's properties, by the ids the file gives both.
#[derive(Debug, Clone, PartialEq)]
pub struct PropertyCopy {
    pub id: GUID,
    pub property: GUID,
}

/// A layer's fields as its record alone gives them.
struct Own {
    kind: Option<Kind>,
    properties: Option<ComponentProperties>,
    content: Content,
}

#[derive(Default)]
struct Content {
    text: Option<String>,
    visible: Option<String>,
}

impl Content {
    fn of(record: &NodeChange, kind: Kind) -> Self {
        let bound = BoundFields::of(record).bound_variables;
        let own = |field: &str, value: String| (!bound.contains_key(field)).then_some(value);
        let characters = record.text_data().and_then(|text| text.characters.clone());
        Self {
            text: own("text", characters.unwrap_or_default()).filter(|_| kind == Kind::Text),
            visible: own("visible", record.visible().unwrap_or(true).to_string()),
        }
    }

    fn get(&self, field: PropertyField) -> Option<&String> {
        match field {
            PropertyField::Text => self.text.as_ref(),
            PropertyField::Visible => self.visible.as_ref(),
            PropertyField::InstanceSwap | PropertyField::SlotContent => None,
        }
    }
}

fn content_digest(content: &str) -> String {
    Sha256::digest(content)
        .iter()
        .map(|byte| format!("{byte:02x}"))
        .collect()
}

/// A variant's copies of its set's properties, each by its own id.
type PropertyCopies = IndexMap<Id, PropertyCopy>;

struct Linker<'t, 'd> {
    tree: &'t Tree<'d>,
    own: TiVec<LayerId, Own>,
    copies: HashMap<LayerId, PropertyCopies>,
}

/// Every layer's links.
pub(super) fn links(
    tree: &Tree<'_>,
    records: &LayerRecords<'_>,
) -> open_pencil_fig::Result<TiVec<LayerId, Links>> {
    let own = own_fields(tree, records)?;
    let mut linker = Linker {
        tree,
        own,
        copies: HashMap::new(),
    };
    for layer in tree.ids() {
        if let Some(set) = linker.set_of(layer) {
            let copies = linker.property_copies(layer, set);
            linker.copies.insert(layer, copies);
        }
    }
    Ok(tree.ids().map(|layer| linker.links(layer)).collect())
}

fn own_fields(
    tree: &Tree<'_>,
    records: &LayerRecords<'_>,
) -> open_pencil_fig::Result<TiVec<LayerId, Own>> {
    let without_record = tree.layers().iter().map(|layer| Own {
        kind: match layer.source {
            Source::Generated(_, generated) => Some(generated.kind()),
            _ => None,
        },
        properties: None,
        content: Content::default(),
    });
    let mut own: TiVec<LayerId, Own> = without_record.collect();
    tree.each_record(records, |layer, record| {
        let kind = Kind::of(record);
        let properties = kind.map(|kind| ComponentProperties::of(record, kind));
        let binds = properties
            .as_ref()
            .is_some_and(|properties| !properties.component_property_references.is_empty());
        own[layer] = Own {
            kind,
            properties,
            content: kind
                .filter(|_| binds)
                .map_or_else(Content::default, |kind| Content::of(record, kind)),
        };
    })?;
    Ok(own)
}

impl Linker<'_, '_> {
    fn kind(&self, layer: LayerId) -> Option<Kind> {
        self.own[layer].kind
    }

    /// The set a variant belongs to.
    fn set_of(&self, layer: LayerId) -> Option<LayerId> {
        if self.kind(layer) != Some(Kind::Component) {
            return None;
        }
        self.tree[layer]
            .parent
            .filter(|&parent| self.kind(parent) == Some(Kind::ComponentSet))
    }

    /// A variant's copies, from its record. Property ids are only unique within a set, as a set
    /// copied in the same file keeps them, so a copy stands only for a property of its own set.
    fn property_copies(&self, variant: LayerId, set: LayerId) -> PropertyCopies {
        let index = &self.tree.document.index;
        let record = self.tree.record_of(self.tree[variant].source);
        let properties = self.definitions(set);
        index.definitions[index.records[record].definitions.range()]
            .iter()
            .filter(|definition| definition.id != NO_GUID && definition.parent != NO_GUID)
            .map(|definition| PropertyCopy {
                id: GUID::unpacked(definition.id),
                property: GUID::unpacked(definition.parent),
            })
            .filter(|copy| {
                let property = id_of(&copy.property);
                properties.iter().any(|found| found.id == property)
            })
            .map(|copy| (id_of(&copy.id), copy))
            .collect()
    }

    fn definitions(&self, layer: LayerId) -> &[PropertyDefinition] {
        self.own[layer]
            .properties
            .as_ref()
            .map_or(&[], |properties| &properties.component_property_definitions)
    }

    /// The variant whose properties a layer's references name: the variant itself or the one it
    /// is drawn in, or, inside an instance, the instance's component. An instance's own
    /// references belong to where it is drawn.
    fn binding_variant(&self, layer: LayerId) -> Option<LayerId> {
        for holder in self.tree.ancestors(layer) {
            if self.copies.contains_key(&holder) {
                return Some(holder);
            }
            if holder != layer && self.kind(holder) == Some(Kind::Instance) {
                return self.tree[holder].component;
            }
        }
        None
    }

    /// The component whose definition a layer is part of, not one an instance around it shows.
    fn component_around(&self, layer: LayerId) -> Option<LayerId> {
        self.tree
            .ancestors(layer)
            .skip(1)
            .find(|&holder| matches!(self.kind(holder), Some(Kind::Component | Kind::Instance)))
            .filter(|&holder| self.kind(holder) == Some(Kind::Component))
    }

    fn own_content(&self, layer: LayerId, reference: &PropertyReference) -> Option<OwnContent> {
        if self.tree[layer].owner.is_some() {
            return None;
        }
        let value = self.own[layer].content.get(reference.field)?;
        let variant = self.component_around(layer)?;
        let default = self
            .definitions(self.set_of(variant)?)
            .iter()
            .find(|definition| definition.id == reference.property_id)
            .map(|definition| &definition.default_value)?;
        (value != default).then(|| OwnContent {
            component_id: self.tree[variant].id.clone(),
            digest: content_digest(value),
        })
    }

    fn links(&self, layer: LayerId) -> Links {
        let own = &self.own[layer];
        let Some(properties) = &own.properties else {
            return Links {
                node_type: own.kind,
                component_property_definitions: Vec::new(),
                component_property_references: Vec::new(),
                component_property_assignments: Entries::new(),
                component_property_values: Entries::new(),
                property_copies: Vec::new(),
            };
        };
        let mut definitions = properties.component_property_definitions.clone();
        if let Some(copies) = self.copies.get(&layer) {
            definitions.retain(|definition| !copies.contains_key(&definition.id));
        }
        let mut references = properties.component_property_references.clone();
        if !references.is_empty()
            && let Some(copies) = self
                .binding_variant(layer)
                .and_then(|variant| self.copies.get(&variant))
        {
            for reference in &mut references {
                if let Some(copy) = copies.get(&reference.property_id) {
                    reference.property_id = id_of(&copy.property);
                    reference.own_content = self.own_content(layer, reference);
                }
            }
        }
        let mut assignments = properties.component_property_assignments.clone();
        if !assignments.is_empty()
            && let Some(copies) = self.tree[layer]
                .component
                .and_then(|main| self.copies.get(&main))
                .filter(|copies| !copies.is_empty())
        {
            assignments = assignments
                .into_iter()
                .map(|(property, value)| {
                    let property = copies
                        .get(&property)
                        .map_or(property, |copy| id_of(&copy.property));
                    (property, value)
                })
                .collect();
        }
        Links {
            node_type: own.kind,
            component_property_values: self
                .variant_values(layer, properties)
                .unwrap_or_else(|| properties.component_property_values.clone()),
            component_property_definitions: definitions,
            component_property_references: references,
            component_property_assignments: assignments,
            property_copies: self
                .copies
                .get(&layer)
                .map(|copies| copies.values().cloned().collect())
                .unwrap_or_default(),
        }
    }

    /// A variant's values by the names its set gives the properties its specs name by id.
    fn variant_values(&self, layer: LayerId, own: &ComponentProperties) -> Option<Entries> {
        if own.variant_prop_specs.is_empty() {
            return None;
        }
        let properties = self.definitions(self.set_of(layer)?);
        Some(
            own.variant_prop_specs
                .iter()
                .map(|spec| {
                    let property = properties
                        .iter()
                        .rfind(|property| property.id == spec.prop_def_id);
                    let name = property.map_or(&spec.prop_def_id, |property| &property.name);
                    (name.clone(), spec.value.clone())
                })
                .collect(),
        )
    }
}
