//! What each instance changes from its component (`instanceOverrides`), as the reader records it
//! while it builds copies (`packages/fig/src/instance-overrides/materialize-instance.ts`).
//!
//! Only which fields are overridden is kept: an override holds what its layer shows once styles
//! and variables are resolved (`takeOverrideValuesFromLayers` in
//! `packages/scene-graph/src/instances/overrides/values.ts`), so its value is the layer's own.

mod fields;

use std::collections::HashMap;
use std::fmt;

use indexmap::{IndexMap, IndexSet};
use open_pencil_fig::expand::{FieldFilter, OccurrenceId, Source as Entry, Step};
use open_pencil_fig::index::{NO_GUID, NONE, guid_string};
use open_pencil_fig::model::NodeChange;
use open_pencil_fig::{Properties, properties::Claim};
use typed_index_collections::TiSlice;

use super::naming::SEPARATOR;
use super::{LayerId, LayerRecords, Links, Place, Source, Tree};
use crate::bindings::{Target, claimed_targets};
use crate::convert::{PropertyField, claimed_entries};
use crate::records::id_of;
use crate::variables::Id;

/// What of a layer an instance overrides; it prints as the scene graph's name for it.
#[derive(Debug, Clone, PartialEq, Eq, Hash)]
pub enum OverriddenField {
    /// A field of the layer, by its name.
    Layer(&'static str),
    /// One variable binding, or its absence.
    Binding(Target),
    /// The value of a component property.
    Assignment(Id),
    /// The mode of a variable collection.
    Mode(Id),
    /// One plugin-data entry, or its absence, by its plugin and key.
    PluginData(String, String),
}

impl fmt::Display for OverriddenField {
    fn fmt(&self, formatter: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Self::Layer(name) => formatter.write_str(name),
            Self::Binding(target) => write!(formatter, "boundVariables/{}", target.key()),
            Self::Assignment(property) => {
                write!(formatter, "componentPropertyAssignments/{property}")
            }
            Self::Mode(collection) => write!(formatter, "variableModes/{collection}"),
            Self::PluginData(plugin, key) => write!(formatter, "pluginData/{plugin}/{key}"),
        }
    }
}

impl OverriddenField {
    /// The component an instance shows.
    pub const COMPONENT: Self = Self::Layer("componentId");
    /// That a layer has bindings of its own, beside each binding overridden.
    pub const BINDINGS: Self = Self::Layer("boundVariables");
    pub const VISIBLE: Self = Self::Layer("visible");
}

/// The fields an instance overrides on one layer.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct Fields {
    pub fields: IndexSet<OverriddenField>,
    /// The component a swap of the layer names that the file lacks, which the layer cannot show.
    pub missing_component: Option<Id>,
    /// Whether the layer is an instance showing another component than the layer it copies, or
    /// naming a missing one.
    is_swapped: bool,
}

/// What an instance overrides. Only the outermost instance around a layer records overrides.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct Overrides {
    /// Fields of the instance itself.
    pub own: Fields,
    /// Fields of the layers inside it, by their path: the component layers leading to one from
    /// the instance, joined as in its id.
    pub layers: IndexMap<String, Fields>,
}

struct Recorder<'t, 'd> {
    tree: &'t Tree<'d>,
    links: &'t TiSlice<LayerId, Links>,
    /// Every layer by its id.
    ids: HashMap<&'t str, LayerId>,
    recorded: HashMap<LayerId, Overrides>,
}

pub(super) fn overrides(
    tree: &Tree<'_>,
    records: &LayerRecords<'_>,
    links: &TiSlice<LayerId, Links>,
) -> open_pencil_fig::Result<HashMap<LayerId, Overrides>> {
    let mut recorder = Recorder {
        tree,
        links,
        ids: tree.ids().map(|at| (tree[at].id.as_str(), at)).collect(),
        recorded: HashMap::new(),
    };
    for (part, fields) in records.parts().iter().enumerate() {
        recorder.part(part, fields)?;
    }
    // The layer a copy copies depends on the swaps around it, and a layer comes before those in it.
    for layer in tree.ids() {
        recorder.swap(layer);
    }
    for layer in tree.ids() {
        recorder.owned_slot(layer);
    }
    Ok(recorder.recorded)
}

impl Recorder<'_, '_> {
    /// The fields overridden on a layer: a copy's by its path in the instance around it, and an
    /// instance's own by the instance. Other layers, such as slot content, have none.
    fn fields(&mut self, layer: LayerId) -> Option<&mut Fields> {
        let tree = self.tree;
        if let Some((owner, path)) = tree.address(layer) {
            let overrides = self.recorded.entry(owner).or_default();
            return Some(overrides.layers.entry(path.to_owned()).or_default());
        }
        self.is_instance(layer)
            .then(|| &mut self.recorded.entry(layer).or_default().own)
    }

    /// The component layer a copy shows before its owner's overrides (`instanceLayerSource`):
    /// the one at its path in the owner's component, or, below a swapped nested instance, in the
    /// component swapped in.
    fn source(&self, copy: LayerId) -> Option<LayerId> {
        let (owner, path) = self.tree.address(copy)?;
        let recorded = self.recorded.get(&owner);
        let is_swapped = |path: &str| {
            let fields = recorded.and_then(|overrides| overrides.layers.get(path));
            fields.is_some_and(|fields| fields.is_swapped)
        };
        let within = path.rmatch_indices(SEPARATOR);
        let swapped = within.map(|(at, _)| at).find(|&at| is_swapped(&path[..at]));
        let path = swapped.map_or(path, |at| &path[at + 1..]);
        if let Some(found) = self.named(path) {
            return Some(found);
        }
        // A layer of an instance's own inside the component, such as slot content, is no copy:
        // its path crosses the instances holding it before it names the layer.
        path.match_indices(SEPARATOR).find_map(|(at, _)| {
            let candidate = self.named(&path[at + 1..])?;
            let mut segments = String::new();
            self.tree.push_segments(candidate, &mut segments);
            (segments[1..] == *path).then_some(candidate)
        })
    }

    /// The layer a path names from its first instance down: a layer of its own, or a copy.
    fn named(&self, path: &str) -> Option<LayerId> {
        if path.contains(SEPARATOR) {
            self.ids.get(format!("I{path}").as_str()).copied()
        } else {
            self.ids.get(path).copied()
        }
    }

    fn record(&mut self, layer: LayerId, fields: impl IntoIterator<Item = OverriddenField>) {
        let mut fields = fields.into_iter().peekable();
        if fields.peek().is_some()
            && let Some(recorded) = self.fields(layer)
        {
            recorded.fields.extend(fields);
        }
    }

    fn is_instance(&self, layer: LayerId) -> bool {
        self.tree
            .is_instance(self.tree.record_of(self.tree[layer].source))
    }

    /// Records what one expansion's owners set on the layers it made.
    fn part(&mut self, part: usize, properties: &Properties<'_>) -> open_pencil_fig::Result<()> {
        let tree = self.tree;
        let expansion = &tree.parts[part].expansion;
        for occurrence in expansion.occurrences.keys() {
            let place = Place { part, occurrence };
            let Some(layer) = tree.layer_at(place) else {
                continue;
            };
            let mut claimed = false;
            for step in properties.steps(occurrence)? {
                let Step::Layer(step) = step else { continue };
                match step.source {
                    Entry::Bound(at) if self.is_made_by(layer, place) => {
                        let visible = expansion.bound[at as usize].visible;
                        if visible.is_some_and(|(_, rank)| rank != NONE) {
                            self.record(layer, [OverriddenField::VISIBLE]);
                        }
                    }
                    Entry::Assignments(list)
                        if tree[layer].owner.is_some() && self.is_made_by(layer, place) =>
                    {
                        let assigned = properties.assigned_by_owners(list)?;
                        let assigned: Vec<_> = assigned
                            .into_iter()
                            .map(|property| self.assigned_property(layer, property))
                            .map(OverriddenField::Assignment)
                            .collect();
                        self.record(layer, assigned);
                    }
                    Entry::Override(_) => claimed |= self.declares(part, step.owner),
                    Entry::Record(_) if step.only.contains(FieldFilter::MODES) => {
                        claimed |= self.declares(part, step.owner);
                    }
                    _ => {}
                }
            }
            if claimed {
                self.claims(properties, place, layer)?;
            }
        }
        Ok(())
    }

    /// The property an assignment on an instance names: the set's, where the file names the copy
    /// of it that the variant shown has (`foldAssignmentOverrides`). The links tell which copies
    /// stand for a set's: such an instance assigns the set's property and no longer the copy.
    fn assigned_property(&self, layer: LayerId, property: u64) -> Id {
        let index = &self.tree.document.index;
        let copied = self.tree[layer].component.and_then(|variant| {
            let record = self.tree.record_of(self.tree[variant].source);
            index.definitions[index.records[record].definitions.range()]
                .iter()
                .find(|definition| definition.id == property && definition.parent != NO_GUID)
        });
        let assignments = &self.links[layer].component_property_assignments;
        let own = guid_string(property);
        copied
            .filter(|_| !assignments.contains_key(&own))
            .map(|definition| guid_string(definition.parent))
            .filter(|set| assignments.contains_key(set))
            .unwrap_or(own)
    }

    /// Whether an expansion is the one a layer was made from, since two may place it.
    fn is_made_by(&self, layer: LayerId, place: Place) -> bool {
        self.tree[layer].source == Source::Placed(place)
    }

    /// Whether an occurrence's record declares overrides: an instance of its own. A copy of a
    /// nested instance carries the claims of the component that holds it, which its layers show
    /// already, and an instance on a page whose component the file lacks keeps its record whole.
    fn declares(&self, part: usize, occurrence: OccurrenceId) -> bool {
        let place = Place { part, occurrence };
        self.tree.layer_at(place).is_some_and(|layer| {
            self.tree[layer].owner.is_none()
                && !self.tree.whole.contains(&layer)
                && self.is_instance(layer)
                && self.is_made_by(layer, place)
        })
    }

    fn claims(
        &mut self,
        properties: &Properties<'_>,
        place: Place,
        layer: LayerId,
    ) -> open_pencil_fig::Result<()> {
        let shown = properties.of(place.occurrence)?;
        for claim in properties.claims(place.occurrence)? {
            if self.declares(place.part, claim.owner) {
                self.record(layer, claimed(&claim, &shown));
            }
        }
        Ok(())
    }

    /// A nested instance showing another component than the layer it copies is swapped, also
    /// where the file lacks the component it names.
    fn swap(&mut self, layer: LayerId) {
        if !self.is_instance(layer) {
            return;
        }
        let Some(source) = self.source(layer) else {
            return;
        };
        let (shown, copied) = (self.tree[layer].component, self.tree[source].component);
        let missing = self.missing_component(layer).filter(|missing| {
            copied.is_some() || self.missing_component(source).as_ref() != Some(missing)
        });
        if (shown != copied || missing.is_some())
            && let Some(recorded) = self.fields(layer)
        {
            recorded.fields.insert(OverriddenField::COMPONENT);
            recorded.is_swapped = shown.is_some() || missing.is_some();
            recorded.missing_component = missing;
        }
    }

    /// The component an instance names that the file lacks.
    fn missing_component(&self, layer: LayerId) -> Option<Id> {
        let found = &self.tree[layer];
        let Source::Placed(place) = found.source else {
            return None;
        };
        let expands = self.tree.occurrence(place).expands;
        (found.component.is_none() && expands != NO_GUID).then(|| guid_string(expands))
    }

    /// A slot in a nested copy showing content of its own, which its owner records as the slot's
    /// assignment: layers that are not copies, or none where the component's layer assigns some
    /// (`recordOwnedSlots`).
    fn owned_slot(&mut self, frame: LayerId) {
        let references = &self.links[frame].component_property_references;
        let slot = references
            .iter()
            .find(|reference| reference.field == PropertyField::SlotContent);
        let Some(slot) = slot.map(|reference| &reference.property_id) else {
            return;
        };
        let mut above = self.tree.ancestors(frame).skip(1);
        let Some(holder) = above.find(|&layer| self.is_instance(layer)) else {
            return;
        };
        let owner = self.tree[holder].owner;
        let assigns = |layer: LayerId| {
            self.links[layer]
                .component_property_assignments
                .contains_key(slot)
        };
        if owner.is_none() || !assigns(holder) {
            return;
        }
        let children = &self.tree[frame].children;
        let inherited = if children.is_empty() {
            self.source(holder).is_some_and(assigns)
        } else {
            children
                .iter()
                .all(|&child| self.tree[child].owner == owner)
        };
        if !inherited {
            self.record(holder, [OverriddenField::Assignment(slot.clone())]);
        }
    }
}

/// What a claim overrides on a layer whose fields are `layer`.
fn claimed(claim: &Claim, layer: &NodeChange) -> Vec<OverriddenField> {
    let mut found: Vec<_> = fields::claimed_fields(claim, layer)
        .map(OverriddenField::Layer)
        .collect();
    let targets = claimed_targets(&claim.fields);
    if !targets.is_empty() {
        found.push(OverriddenField::BINDINGS);
    }
    found.extend(targets.into_iter().map(OverriddenField::Binding));
    let modes = claim.fields.variable_mode_by_set_map();
    let modes = modes
        .into_iter()
        .flat_map(|map| map.entries.iter().flatten());
    found.extend(modes.filter_map(|entry| {
        let collection = entry.variable_set_id.as_ref()?.guid.as_ref()?;
        Some(OverriddenField::Mode(id_of(collection)))
    }));
    found.extend(
        claimed_entries(&claim.fields)
            .map(|(plugin, key)| OverriddenField::PluginData(plugin.to_owned(), key.to_owned())),
    );
    found
}
