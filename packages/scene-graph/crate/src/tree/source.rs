//! What each layer keeps of the record it was read from (`SourceMetadata` in
//! `packages/scene-graph/src/types.ts`), so a save can write back what its fields do not hold.
//!
//! A layer outside components keeps its whole record. Any other keeps its place among its
//! siblings, its saved layout, and its scale (`occurrenceMetadata` in
//! `packages/fig/src/instance-overrides/materialize-instance.ts`), with the few record fields a
//! save of it needs.

mod fields;

use std::collections::{HashMap, HashSet};
use std::rc::Rc;

use open_pencil_fig::expand::OccurrenceId;
use open_pencil_fig::index::{NO_GUID, RecordId};
use open_pencil_fig::model::{
    ComponentPropAssignment, GUID, NodeChange, NodeField, VariableDataMap, VariableDataMapEntry,
};

use super::{
    Fields, LayerId, Links, OverriddenField, Overrides, Place, PropertyCopy, Source, Tree,
};
use crate::bindings::{consumption_entries, entry_binding};
use crate::variables::Variables;

/// What a layer keeps of its record.
#[derive(Debug, Clone, Default, PartialEq)]
pub struct SourceMetadata {
    /// The record of a layer outside components, which it keeps whole. A blob in it is an index
    /// into the file's blobs.
    pub record: Option<Rc<NodeChange>>,
    /// Where the file orders the layer among its siblings.
    pub order_key: Option<String>,
    /// The auto layout fields its record sets. Layers of one record share them.
    pub layout: Rc<NodeChange>,
    /// The scale an instance was placed at.
    pub uniform_scale_factor: Option<f64>,
    /// Record fields the reader sets over the record's own, or on a layer that keeps none.
    pub fields: Option<Box<NodeChange>>,
    /// A variant's copies of its set's properties: its own fields name the set's instead.
    pub property_copies: Vec<PropertyCopy>,
    /// An instance's slot assignments whose content no layer shows.
    pub hidden_slot_assignments: Vec<ComponentPropAssignment>,
}

impl SourceMetadata {
    /// The record fields a layer keeps as saved, by their names in the file (`rawNodeFields`),
    /// but for `property_copies`, which stand in for its `componentPropDefs`.
    pub fn raw_fields(&self) -> NodeChange {
        let mut raw = self
            .record
            .as_deref()
            .map(|record| picked(record, fields::RAW))
            .unwrap_or_default();
        if let Some(set) = self.fields.as_deref() {
            for field in set.fields() {
                raw.copy_from(set, field);
            }
        }
        if !self.property_copies.is_empty() {
            raw.set_component_prop_defs(None);
        }
        raw
    }
}

/// These fields of a record, as the reader keeps them.
fn picked(record: &NodeChange, fields: &[NodeField]) -> NodeChange {
    let mut picked = NodeChange::default();
    for &field in fields {
        if record.has(field) && !fields::is_meaningless(record, field) {
            picked.copy_from(record, field);
        }
    }
    picked
}

/// What every layer keeps, in the order of the tree's layers.
pub(super) fn sources(
    tree: &Tree<'_>,
    links: &[Links],
    overrides: &HashMap<LayerId, Overrides>,
) -> open_pencil_fig::Result<Vec<SourceMetadata>> {
    let binds = |fields: &Fields| fields.fields.contains(&OverriddenField::BINDINGS);
    let variables = overrides
        .values()
        .any(|instance| binds(&instance.own) || instance.layers.values().any(binds))
        .then(|| Variables::read(tree.document))
        .transpose()?
        .map(|(variables, _)| variables);
    // A layer another is drawn with has no record, and a layout without fields.
    let mut sources = vec![SourceMetadata::default(); tree.layers().len()];
    // Copies of one component layer nearly always keep the layout it has.
    let mut layouts: HashMap<RecordId, Rc<NodeChange>> = HashMap::new();
    tree.each_record(|layer, record| {
        let at = tree.record_of(tree[layer].source);
        let layout = picked(record, fields::LAYOUT);
        let known = layouts.get(&at).filter(|known| ***known == layout).cloned();
        let layout = known.unwrap_or_else(|| {
            let layout = Rc::new(layout);
            layouts.insert(at, Rc::clone(&layout));
            layout
        });
        let symbol = record.symbol_data();
        let is_instance = tree.is_instance(at);
        let set = is_instance
            .then(|| missing_component(tree, layer, record))
            .flatten();
        let overridden = variables.as_ref().zip(overridden(tree, layer, overrides));
        let unheld = overridden.map(|(held, fields)| missing_variables(record, fields, held));
        let set = match unheld.filter(|entries| !entries.is_empty()) {
            Some(entries) => {
                let mut set = set.unwrap_or_default();
                set.set_parameter_consumption_map(Some(VariableDataMap {
                    entries: Some(entries),
                }));
                Some(set)
            }
            None => set,
        };
        sources[layer.0] = SourceMetadata {
            record: tree.whole.contains(&layer).then(|| Rc::clone(record)),
            order_key: record.parent_index().map(|parent| parent.position.clone()),
            layout,
            uniform_scale_factor: symbol.and_then(|symbol| symbol.uniform_scale_factor),
            fields: set.map(Box::new),
            property_copies: links[layer.0].property_copies.clone(),
            hidden_slot_assignments: if is_instance && tree[layer].owner.is_none() {
                hidden_slots(tree, layer, record)
            } else {
                Vec::new()
            },
        };
    })?;
    Ok(sources)
}

/// What is overridden on a layer: a copy's by its path in the instance around it.
fn overridden<'o>(
    tree: &Tree<'_>,
    layer: LayerId,
    overrides: &'o HashMap<LayerId, Overrides>,
) -> Option<&'o Fields> {
    match tree.address(layer) {
        Some((owner, path)) => overrides.get(&owner)?.layers.get(path),
        None => overrides.get(&layer).map(|instance| &instance.own),
    }
}

/// The entries of an override that bind a layer to variables the file lacks, which a save writes
/// back, as no variable can stand for them (`keepEntryOfUnheldVariable` in
/// `packages/fig/src/instance-overrides/bindings/variables.ts`).
fn missing_variables(
    record: &NodeChange,
    overridden: &Fields,
    variables: &Variables,
) -> Vec<VariableDataMapEntry> {
    let entries = consumption_entries(record).into_iter();
    entries
        .filter(|entry| {
            entry_binding(entry).is_some_and(|binding| {
                let field = OverriddenField::Binding(binding.target);
                overridden.fields.contains(&field)
                    && variables.variable(&binding.variable).is_none()
            })
        })
        .cloned()
        .collect()
}

/// What an instance's record says about its component when the file lacks it, but for entries that
/// address the instance itself, whose values its own fields hold (`keepMissingComponent` in
/// `packages/fig/src/document/component/missing.ts`). A copy keeps none: its owner records the
/// swap.
fn missing_component(tree: &Tree<'_>, layer: LayerId, record: &NodeChange) -> Option<NodeChange> {
    let found = &tree[layer];
    if found.component.is_some() || found.owner.is_some() {
        return None;
    }
    let shown = record.symbol_data()?.symbol_id.as_ref()?.packed();
    let own = tree.document.index.records[tree.record_of(found.source)].component;
    let is_inside = |entry: &NodeChange| {
        let guids = entry.guid_path().and_then(|path| path.guids.as_deref());
        match guids.unwrap_or_default() {
            [first] => {
                let first = first.packed();
                first != shown && (own == NO_GUID || first != own)
            }
            _ => true,
        }
    };
    let mut saved = picked(record, fields::MISSING_COMPONENT);
    if let Some(mut symbol) = saved.take_symbol_data() {
        if let Some(entries) = &mut symbol.symbol_overrides {
            entries.retain(is_inside);
        }
        symbol.symbol_overrides = symbol
            .symbol_overrides
            .filter(|entries| !entries.is_empty());
        saved.set_symbol_data(Some(symbol));
    }
    if let Some(mut derived) = saved.take_derived_symbol_data() {
        derived.retain(is_inside);
        saved.set_derived_symbol_data((!derived.is_empty()).then_some(derived));
    }
    if saved
        .component_prop_assignments()
        .is_some_and(Vec::is_empty)
    {
        saved.set_component_prop_assignments(None);
    }
    Some(saved)
}

/// The content frame an assignment gives a slot, unless it names the component's own content.
fn assigned_content(assignment: &ComponentPropAssignment) -> Option<u64> {
    let value = assignment.var_value.as_ref()?.value.as_ref()?;
    let content = value.slot_content_id_value.as_ref()?.guid.as_ref()?;
    Some(GUID::packed(content)).filter(|&content| content != NO_GUID)
}

/// The slot assignments an instance's record holds that nothing inside it shows
/// (`slotContentLayers` in `packages/fig/src/instance-overrides/slot-records.ts`).
fn hidden_slots(
    tree: &Tree<'_>,
    layer: LayerId,
    record: &NodeChange,
) -> Vec<ComponentPropAssignment> {
    let Source::Placed(place) = tree[layer].source else {
        return Vec::new();
    };
    let assignments = record.component_prop_assignments().into_iter().flatten();
    let mut assigned = assignments
        .filter_map(|assignment| Some((assignment, assigned_content(assignment)?)))
        .peekable();
    if assigned.peek().is_none() || tree.occurrence(place).main == RecordId::NONE {
        return Vec::new();
    }
    let shown = shown_content(tree, place);
    assigned
        .filter(|(_, content)| !shown.contains(content))
        .map(|(assignment, _)| assignment.clone())
        .collect()
}

/// The content frames shown in slots below an instance.
fn shown_content(tree: &Tree<'_>, instance: Place) -> HashSet<u64> {
    let slots = &tree.parts[instance.part].expansion.slots;
    let below = usize::from(instance.occurrence) + 1..usize::from(tree.occurrence(instance).end);
    below
        .filter_map(|at| slots.get(&OccurrenceId::from(at)))
        .map(|&content| tree.document.index.records[content].guid)
        .collect()
}
