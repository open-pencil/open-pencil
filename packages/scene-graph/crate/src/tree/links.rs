//! The component properties each layer defines, binds, and assigns, once every layer is known:
//! a variant's copies of its set's properties stand for the set's
//! (`packages/fig/src/document/component/links.ts`), and its values are named by them
//! (`resolveVariantPropertyValues` in `values.ts`).

use std::collections::HashMap;

use open_pencil_fig::index::{NO_GUID, guid_string};
use open_pencil_fig::model::NodeChange;
use serde::Serialize;
use sha2::{Digest, Sha256};

use super::{LayerId, Source, Tree};
use crate::convert::{
    BoundFields, Component, Kind, OwnContent, PropertyDefinition, PropertyField, PropertyReference,
};
use crate::records::Entries;
use crate::variables::Id;

/// What a layer says about component properties.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Links {
    /// What kind of layer it is, or `None` for a record that makes none.
    pub node_type: Option<Kind>,
    pub component_property_definitions: Vec<PropertyDefinition>,
    pub component_property_references: Vec<PropertyReference>,
    pub component_property_assignments: Entries,
    pub component_property_values: Entries,
}

/// A layer's fields as its record alone gives them.
struct Own {
    kind: Option<Kind>,
    component: Option<Component>,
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

/// A variant's copies of its set's properties, each by its own id to the property's.
type PropertyCopies = HashMap<Id, Id>;

struct Linker<'t, 'd> {
    tree: &'t Tree<'d>,
    own: Vec<Own>,
    copies: HashMap<LayerId, PropertyCopies>,
}

/// Every layer's links, in the order of the tree's layers.
pub(super) fn links(tree: &Tree<'_>) -> open_pencil_fig::Result<Vec<Links>> {
    let own = own_fields(tree)?;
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

fn own_fields(tree: &Tree<'_>) -> open_pencil_fig::Result<Vec<Own>> {
    let nothing = tree.document.expand_nothing();
    let records = tree.document.properties(&nothing)?;
    let of = |record: &NodeChange| {
        let kind = Kind::of(record);
        let component = kind.map(|kind| Component::of(record, kind));
        let binds = component
            .as_ref()
            .is_some_and(|component| !component.component_property_references.is_empty());
        Own {
            kind,
            component,
            content: kind
                .filter(|_| binds)
                .map_or_else(Content::default, |kind| Content::of(record, kind)),
        }
    };
    let mut own: Vec<Option<Own>> = Vec::new();
    own.resize_with(tree.layers().len(), || None);
    for (part, expanded) in tree.parts.iter().enumerate() {
        let properties = tree.document.properties(&expanded.expansion)?;
        for (at, layer) in expanded.layers.iter().enumerate() {
            let Some(layer) = *layer else { continue };
            // A layer two expansions place is converted from the one that made it.
            if let Source::Placed(place) = tree[layer].source
                && place.part == part
                && usize::from(place.occurrence) == at
            {
                own[layer.0] = Some(of(&*properties.of(place.occurrence)?));
            }
        }
    }
    tree.ids()
        .zip(own)
        .map(|(layer, own)| match (own, tree[layer].source) {
            (Some(own), _) => Ok(own),
            (None, Source::Generated(_, generated)) => Ok(Own {
                kind: Some(generated.kind()),
                component: None,
                content: Content::default(),
            }),
            (None, source) => {
                let record = records.completed(tree.record_of(source))?;
                Ok(record.map_or(
                    Own {
                        kind: None,
                        component: None,
                        content: Content::default(),
                    },
                    |record| of(&record),
                ))
            }
        })
        .collect()
}

impl Linker<'_, '_> {
    fn kind(&self, layer: LayerId) -> Option<Kind> {
        self.own[layer.0].kind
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
            .map(|definition| (guid_string(definition.id), guid_string(definition.parent)))
            .filter(|(_, property)| properties.iter().any(|found| found.id == *property))
            .collect()
    }

    fn definitions(&self, layer: LayerId) -> &[PropertyDefinition] {
        self.own[layer.0]
            .component
            .as_ref()
            .map_or(&[], |component| &component.component_property_definitions)
    }

    /// The variant whose properties a layer's references name: the variant itself or the one it
    /// is drawn in, or, inside an instance, the instance's component. An instance's own
    /// references belong to where it is drawn.
    fn binding_variant(&self, layer: LayerId) -> Option<LayerId> {
        let mut at = Some(layer);
        while let Some(holder) = at {
            if self.copies.contains_key(&holder) {
                return Some(holder);
            }
            if holder != layer && self.kind(holder) == Some(Kind::Instance) {
                return self.tree[holder].component;
            }
            at = self.tree[holder].parent;
        }
        None
    }

    /// The component whose definition a layer is part of, not one an instance around it shows.
    fn component_around(&self, layer: LayerId) -> Option<LayerId> {
        let mut holder = self.tree[layer].parent?;
        while self.kind(holder) != Some(Kind::Component) {
            if self.kind(holder) == Some(Kind::Instance) {
                return None;
            }
            holder = self.tree[holder].parent?;
        }
        Some(holder)
    }

    fn own_content(&self, layer: LayerId, reference: &PropertyReference) -> Option<OwnContent> {
        if self.tree[layer].owner.is_some() {
            return None;
        }
        let value = self.own[layer.0].content.get(reference.field)?;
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
        let own = &self.own[layer.0];
        let Some(component) = &own.component else {
            return Links {
                node_type: own.kind,
                component_property_definitions: Vec::new(),
                component_property_references: Vec::new(),
                component_property_assignments: Entries::new(),
                component_property_values: Entries::new(),
            };
        };
        let mut definitions = component.component_property_definitions.clone();
        if let Some(copies) = self.copies.get(&layer) {
            definitions.retain(|definition| !copies.contains_key(&definition.id));
        }
        let mut references = component.component_property_references.clone();
        if !references.is_empty()
            && let Some(copies) = self
                .binding_variant(layer)
                .and_then(|variant| self.copies.get(&variant))
        {
            for reference in &mut references {
                if let Some(property) = copies.get(&reference.property_id) {
                    reference.property_id.clone_from(property);
                    reference.own_content = self.own_content(layer, reference);
                }
            }
        }
        let mut assignments = component.component_property_assignments.clone();
        if !assignments.is_empty()
            && let Some(copies) = self.tree[layer]
                .component
                .and_then(|main| self.copies.get(&main))
                .filter(|copies| !copies.is_empty())
        {
            assignments = assignments
                .into_iter()
                .map(|(property, value)| {
                    let property = copies.get(&property).cloned().unwrap_or(property);
                    (property, value)
                })
                .collect();
        }
        Links {
            node_type: own.kind,
            component_property_values: self
                .variant_values(layer, component)
                .unwrap_or_else(|| component.component_property_values.clone()),
            component_property_definitions: definitions,
            component_property_references: references,
            component_property_assignments: assignments,
        }
    }

    /// A variant's values by the names its set gives the properties its specs name by id.
    fn variant_values(&self, layer: LayerId, component: &Component) -> Option<Entries> {
        if component.variant_prop_specs.is_empty() {
            return None;
        }
        let properties = self.definitions(self.set_of(layer)?);
        Some(
            component
                .variant_prop_specs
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
