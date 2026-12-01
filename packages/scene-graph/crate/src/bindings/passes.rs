//! What a page's layers take from the variables they bind, as the reader's document binding
//! passes give it once the layers exist (`applyDocument*Bindings` in
//! `packages/fig/src/document/bindings/`): bound numbers, the colors of paints an instance
//! copies from its component, visibility, and text.

use std::cell::RefCell;
use std::collections::{HashMap, HashSet};
use std::rc::Rc;

use open_pencil_fig::Document;
use open_pencil_fig::expand::{Expansion, OccurrenceId, Source, Step};
use open_pencil_fig::index::RecordId;
use open_pencil_fig::model::{NodeChange, NodeType, Paint, StyleType};
use serde::Serialize;

use super::fields::{EffectProperty, Field, PaintList, Target};
use super::read::{Binding, bindings, consumption_entries, declared_units, text_style_bindings};
use crate::variables::text::{variable_text, variable_truthy};
use crate::variables::{Color, Id, Literal, Memo, Variables};

/// A value a binding gives its target, as the scene graph holds it.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(untagged)]
pub enum BoundValue {
    Boolean(bool),
    Number(f64),
    Text(String),
    /// A text length in pixels, as a bound line height or letter spacing sets it.
    Length {
        value: f64,
        unit: &'static str,
    },
    /// A paint's color, its alpha the paint's opacity.
    Paint {
        color: Color,
        opacity: f64,
    },
    /// An effect's color, alpha included.
    Color(Color),
}

/// The values one layer takes from its bindings, by target.
#[derive(Debug, Clone, PartialEq)]
pub struct LayerValues {
    pub occurrence: OccurrenceId,
    pub values: Vec<(Target, BoundValue)>,
}

/// A field an instance overrides on a layer of its expansion, which its binding then leaves.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Overridden {
    Size,
    Visible,
    Text,
    Paints(PaintList),
}

/// What the passes read of one occurrence.
struct Layer {
    record: NodeChange,
    parent: OccurrenceId,
    instance: bool,
    text: bool,
    /// The modes the layer's own record sets, by collection.
    modes: Vec<(Id, Id)>,
    /// The fields instances override on it, each with the instance overriding it.
    overrides: Vec<(OccurrenceId, Overridden)>,
    /// The record it places, and the component it expands, if any.
    source: RecordId,
    expands: Option<RecordId>,
    /// A width and height Figma saved for it in derived data, which its bindings leave.
    derived_size: bool,
    /// The scale of the instances it is inside, multiplied.
    layout_scale: f64,
    /// The units each numeric binding records, scaled with the instances around it.
    units: HashMap<Field, f64>,
    bindings: Vec<Binding>,
}

fn guid_id(guid: &open_pencil_fig::model::GUID) -> Id {
    open_pencil_fig::index::guid_string(u64::from(guid.session_id) << 32 | u64::from(guid.local_id))
}

/// The fields an override entry sets that its instance then owns, as materializing records them.
fn overridden_fields(entry: &NodeChange) -> Vec<Overridden> {
    let mut fields = Vec::new();
    if entry.size().is_some() {
        fields.push(Overridden::Size);
    }
    if entry.visible().is_some() {
        fields.push(Overridden::Visible);
    }
    // A text claim is one that carries characters.
    if entry
        .text_data()
        .is_some_and(|text| text.characters.is_some())
    {
        fields.push(Overridden::Text);
    }
    if entry.fill_paints().is_some() {
        fields.push(Overridden::Paints(PaintList::Fills));
    }
    if entry.stroke_paints().is_some() {
        fields.push(Overridden::Paints(PaintList::Strokes));
    }
    fields
}

struct Passes<'a> {
    document: &'a Document,
    variables: &'a Variables,
    /// Records decoded whole, the collections bound under each, and the modes each is laid
    /// out in, found as a saved size is asked about.
    records: RefCell<HashMap<RecordId, Rc<NodeChange>>>,
    under: RefCell<HashMap<RecordId, Rc<HashSet<Id>>>>,
    laid_out: RefCell<HashMap<RecordId, Rc<HashMap<Id, Id>>>>,
    layers: Vec<Layer>,
}

impl Passes<'_> {
    fn layer(&self, occurrence: OccurrenceId) -> &Layer {
        &self.layers[usize::from(occurrence)]
    }

    /// The layer and each layer above it, nearest first.
    fn ancestry(&self, occurrence: OccurrenceId) -> impl Iterator<Item = OccurrenceId> + '_ {
        let mut current = occurrence;
        core::iter::from_fn(move || {
            if current == OccurrenceId::NONE {
                return None;
            }
            let at = current;
            current = self.layer(at).parent;
            Some(at)
        })
    }

    /// The mode a layer is in for a collection: the nearest mode set on it or above it, else
    /// the collection's default (`getNodeVariableModeId`).
    fn mode(&self, occurrence: OccurrenceId, collection: &str) -> String {
        self.ancestry(occurrence)
            .find_map(|at| {
                self.layer(at)
                    .modes
                    .iter()
                    .find(|(set, _)| set == collection)
                    .map(|(_, mode)| mode.clone())
            })
            .unwrap_or_else(|| self.variables.default_mode(collection).to_owned())
    }

    /// A variable's value in the modes a layer is in (`resolveVariableForNode`).
    fn resolve_for(&self, occurrence: OccurrenceId, variable: &str) -> Option<Literal> {
        let mode_for = |collection: &str| self.mode(occurrence, collection);
        self.variables
            .resolve_in(variable, &mode_for, &mut Memo::new())
    }

    /// Whether the nearest instance at or above a layer overrides one of its fields.
    fn overridden_in_instance(&self, occurrence: OccurrenceId, field: Overridden) -> bool {
        self.ancestry(occurrence)
            .find(|&at| self.layer(at).instance)
            .is_some_and(|instance| {
                self.layer(occurrence)
                    .overrides
                    .contains(&(instance, field))
            })
    }

    /// Whether a layer is an instance, or a layer an instance copies from its component, with
    /// a paint list no instance at or above it overrides (`copiesComponentPaints`).
    fn copies_component_paints(&self, occurrence: OccurrenceId, list: PaintList) -> bool {
        let mut copied = false;
        for at in self.ancestry(occurrence) {
            if !self.layer(at).instance {
                continue;
            }
            copied = true;
            if self
                .layer(occurrence)
                .overrides
                .contains(&(at, Overridden::Paints(list)))
            {
                return false;
            }
        }
        copied
    }

    fn record(&self, id: RecordId) -> Rc<NodeChange> {
        if let Some(known) = self.records.borrow().get(&id) {
            return Rc::clone(known);
        }
        let record = Rc::new(self.document.record(id).unwrap_or_default());
        self.records.borrow_mut().insert(id, Rc::clone(&record));
        record
    }

    /// The modes a record's own record sets, by collection.
    fn modes_set(record: &NodeChange) -> Option<HashMap<Id, Id>> {
        let entries = record.variable_mode_by_set_map()?.entries.as_ref()?;
        Some(
            entries
                .iter()
                .filter_map(|entry| {
                    let set = entry.variable_set_id.as_ref()?.guid.as_ref()?;
                    Some((guid_id(set), guid_id(entry.variable_mode_id.as_ref()?)))
                })
                .collect(),
        )
    }

    /// The modes a record is in where the document lays it out: those set above it, then its
    /// own, or an instance's component's where it sets none (`modesInDocument`).
    fn laid_out_modes(&self, id: RecordId) -> Rc<HashMap<Id, Id>> {
        if let Some(known) = self.laid_out.borrow().get(&id) {
            return Rc::clone(known);
        }
        let index = &self.document.index;
        let record = self.record(id);
        let mut modes = index
            .find(index.records[id].parent)
            .map(|parent| (*self.laid_out_modes(parent)).clone())
            .unwrap_or_default();
        let component = (index.records[id].ty == index.ids.instance)
            .then(|| index.find(index.records[id].component))
            .flatten()
            .map(|component| self.record(component));
        let own =
            Self::modes_set(&record).or_else(|| component.as_deref().and_then(Self::modes_set));
        modes.extend(own.into_iter().flatten());
        let modes = Rc::new(modes);
        self.laid_out.borrow_mut().insert(id, Rc::clone(&modes));
        modes
    }

    /// The collections whose modes decide the variables bound under a record: by it, its
    /// layers, and the components it shows, through aliases (`createBoundCollections`).
    fn collections_under(&self, id: RecordId) -> Rc<HashSet<Id>> {
        if let Some(known) = self.under.borrow().get(&id) {
            return Rc::clone(known);
        }
        // A component that shows itself bounds the walk.
        self.under.borrow_mut().insert(id, Rc::default());
        let index = &self.document.index;
        let record = self.record(id);
        let mut variables = Vec::new();
        variables_bound_by(self.variables, &record, &mut variables);
        let mut collections: HashSet<Id> = variables
            .iter()
            .flat_map(|variable| self.variables.collections_resolving(variable))
            .collect();
        let used = record
            .symbol_data()
            .into_iter()
            .flat_map(|data| {
                data.symbol_id.iter().chain(
                    data.symbol_overrides
                        .iter()
                        .flatten()
                        .filter_map(|entry| entry.overridden_symbol_id()),
                )
            })
            .filter_map(|guid| {
                index.find(u64::from(guid.session_id) << 32 | u64::from(guid.local_id))
            });
        for layer in index.children(id).iter().copied().chain(used) {
            collections.extend(self.collections_under(layer).iter().cloned());
        }
        let collections = Rc::new(collections);
        self.under.borrow_mut().insert(id, Rc::clone(&collections));
        collections
    }

    /// Whether a width and height Figma saved for a layer stay: those of saved derived data, and
    /// an instance's own, unless the modes it is placed in give a collection bound under it
    /// another mode than the modes the document lays it out in (`differsFromDocument`).
    fn saved_size(&self, occurrence: OccurrenceId) -> bool {
        let layer = self.layer(occurrence);
        if layer.derived_size {
            return true;
        }
        if !layer.instance || layer.record.size().is_none() {
            return false;
        }
        let mut placed: HashMap<Id, Id> = HashMap::new();
        for at in self.ancestry(occurrence) {
            for (collection, mode) in &self.layer(at).modes {
                placed
                    .entry(collection.clone())
                    .or_insert_with(|| mode.clone());
            }
        }
        let laid_out = self.laid_out_modes(layer.source);
        let bound = self.collections_under(layer.source);
        let swapped_in = layer
            .expands
            .map(|component| self.collections_under(component));
        let mode_in = |modes: &HashMap<Id, Id>, collection: &str| {
            modes
                .get(collection)
                .cloned()
                .unwrap_or_else(|| self.variables.default_mode(collection).to_owned())
        };
        let differs = placed.keys().chain(laid_out.keys()).any(|collection| {
            (bound.contains(collection)
                || swapped_in
                    .as_ref()
                    .is_some_and(|swapped| swapped.contains(collection)))
                && mode_in(&placed, collection) != mode_in(&laid_out, collection)
        });
        !differs
    }

    /// Bound numbers in the mode of each variable's collection, in scene units
    /// (`applyDocumentLayoutBindings`).
    fn numbers(&self, occurrence: OccurrenceId, values: &mut Vec<(Target, BoundValue)>) {
        let layer = self.layer(occurrence);
        let sizes_overridden = layer
            .overrides
            .iter()
            .any(|(_, field)| *field == Overridden::Size);
        for binding in &layer.bindings {
            let Target::Field(field) = binding.target else {
                continue;
            };
            if !field.is_numeric() {
                continue;
            }
            if matches!(field, Field::Width | Field::Height)
                && (sizes_overridden || self.saved_size(occurrence))
            {
                continue;
            }
            let Some(variable) = self.variables.variable(&binding.variable) else {
                continue;
            };
            let mode = self.mode(occurrence, &variable.collection_id);
            let Some(Literal::Number(value)) = self.variables.resolve(&variable.id, Some(&mode))
            else {
                continue;
            };
            let value = if field == Field::Opacity {
                BoundValue::Number((value * 0.01).clamp(0.0, 1.0))
            } else {
                let scale = layer.units.get(&field).copied().unwrap_or(match field {
                    Field::Rotation => 1.0,
                    _ => layer.layout_scale,
                });
                let value = value * scale;
                if field.is_text_length() {
                    BoundValue::Length {
                        value,
                        unit: "PIXELS",
                    }
                } else {
                    BoundValue::Number(value)
                }
            };
            values.push((binding.target, value));
        }
    }

    /// What a text's style binds, resolved in the text's modes, its lengths scaled with the
    /// instance it is in; these replace the values of the text's own bindings of those fields
    /// (`applyDocumentTextStyleBindings`).
    fn text_style(&self, occurrence: OccurrenceId, values: &mut Vec<(Target, BoundValue)>) {
        let layer = self.layer(occurrence);
        if !layer.text {
            return;
        }
        let index = &self.document.index;
        let Some(style) = layer
            .record
            .style_id_for_text()
            .and_then(|reference| reference.guid.as_ref())
            .and_then(|guid| {
                index.find(u64::from(guid.session_id) << 32 | u64::from(guid.local_id))
            })
        else {
            return;
        };
        let style = self.record(style);
        if style.style_type() != Some(&StyleType::Text) {
            return;
        }
        for binding in text_style_bindings(&style) {
            let Target::Field(field) = binding.target else {
                continue;
            };
            if !field.is_numeric() {
                continue;
            }
            let Some(Literal::Number(value)) = self.resolve_for(occurrence, &binding.variable)
            else {
                continue;
            };
            let scale = if field.is_text_style_length() {
                layer.layout_scale
            } else {
                1.0
            };
            let value = value * scale;
            if !value.is_finite() {
                continue;
            }
            let value = if field.is_text_length() {
                BoundValue::Length {
                    value,
                    unit: "PIXELS",
                }
            } else {
                BoundValue::Number(value)
            };
            values.retain(|(target, _)| *target != binding.target);
            values.push((binding.target, value));
        }
    }

    /// The colors of bound paints an instance copies from its component, in the instance's own
    /// modes (`applyDocumentPaintBindings`). Other bound paints keep the colors Figma saved.
    fn paints(&self, occurrence: OccurrenceId, values: &mut Vec<(Target, BoundValue)>) {
        let layer = self.layer(occurrence);
        for binding in &layer.bindings {
            let Target::Paint { list, index } = binding.target else {
                continue;
            };
            if !self.copies_component_paints(occurrence, list) {
                continue;
            }
            let paints = match list {
                PaintList::Fills => layer.record.fill_paints(),
                PaintList::Strokes => layer.record.stroke_paints(),
            };
            let Some(paint) = paints.and_then(|paints| paints.get(index)) else {
                continue;
            };
            let Some(Literal::Color(color)) = self.resolve_for(occurrence, &binding.variable)
            else {
                continue;
            };
            values.push((
                binding.target,
                shown_color(paint, color).unwrap_or(BoundValue::Paint {
                    color: Color { a: 1.0, ..color },
                    opacity: color.a,
                }),
            ));
        }
    }

    /// Bound effect properties in the layer's modes, its lengths scaled with the instance it is
    /// in (`applyDocumentEffectBindings`). A file saves the default mode's values even on a
    /// layer set to another mode, so these are resolved again.
    fn effects(&self, occurrence: OccurrenceId, values: &mut Vec<(Target, BoundValue)>) {
        let layer = self.layer(occurrence);
        for binding in &layer.bindings {
            let Target::Effect { property, .. } = binding.target else {
                continue;
            };
            let value = match (property, self.resolve_for(occurrence, &binding.variable)) {
                (EffectProperty::Color, Some(Literal::Color(color))) => BoundValue::Color(color),
                (EffectProperty::Color, _) | (_, None) => continue,
                (_, Some(Literal::Number(length))) => {
                    let length = length * layer.layout_scale;
                    if !length.is_finite() {
                        continue;
                    }
                    BoundValue::Number(length)
                }
                (_, Some(_)) => continue,
            };
            values.push((binding.target, value));
        }
    }

    /// Visibility and text in the layer's modes (`applyDocumentValueBindings`). Visibility an
    /// instance overrides keeps its own; Figma shows a layer bound to text that reads as true.
    fn texts_and_visibility(
        &self,
        occurrence: OccurrenceId,
        values: &mut Vec<(Target, BoundValue)>,
    ) {
        let layer = self.layer(occurrence);
        for binding in &layer.bindings {
            match binding.target {
                Target::Field(Field::Visible)
                    if !self.overridden_in_instance(occurrence, Overridden::Visible) =>
                {
                    if let Some(visible) = self
                        .resolve_for(occurrence, &binding.variable)
                        .as_ref()
                        .and_then(variable_truthy)
                    {
                        values.push((binding.target, BoundValue::Boolean(visible)));
                    }
                }
                Target::Field(Field::Text) if layer.text => {
                    if let Some(text) = self
                        .resolve_for(occurrence, &binding.variable)
                        .as_ref()
                        .and_then(variable_text)
                    {
                        values.push((binding.target, BoundValue::Text(text)));
                    }
                }
                _ => {}
            }
        }
    }
}

/// The variables a record's consumption maps name, its text ranges' and its overrides' too
/// (`variablesBoundBy`).
fn variables_bound_by(variables: &Variables, record: &NodeChange, found: &mut Vec<Id>) {
    fn visit(
        variables: &Variables,
        data: &open_pencil_fig::model::VariableData,
        found: &mut Vec<Id>,
    ) {
        let Some(value) = data.value.as_deref() else {
            return;
        };
        if let Some(id) = value
            .alias
            .as_deref()
            .and_then(|alias| variables.reference(alias))
        {
            found.push(id);
        }
        for argument in value
            .expression_value
            .as_ref()
            .and_then(|expression| expression.expression_arguments.as_ref())
            .into_iter()
            .flatten()
        {
            visit(variables, argument, found);
        }
    }
    for entry in consumption_entries(record) {
        if let Some(data) = entry.variable_data.as_deref() {
            visit(variables, data, found);
        }
    }
    for range in record
        .text_data()
        .and_then(|text| text.style_override_table.as_ref())
        .into_iter()
        .flatten()
    {
        variables_bound_by(variables, range, found);
    }
    for entry in record
        .symbol_data()
        .and_then(|data| data.symbol_overrides.as_ref())
        .into_iter()
        .flatten()
    {
        variables_bound_by(variables, entry, found);
    }
}

/// The paint as it stands where it already shows `color`, as a bound paint stores it.
fn shown_color(paint: &Paint, color: Color) -> Option<BoundValue> {
    let saved = paint.color.as_ref()?;
    let opacity = paint.opacity.unwrap_or(1.0);
    let close = |a: f64, b: f64| (a - b).abs() <= 1e-6;
    (close(saved.r, color.r)
        && close(saved.g, color.g)
        && close(saved.b, color.b)
        && close(opacity, color.a)
        && saved.a == 1.0)
        .then_some(BoundValue::Paint {
            color: Color {
                r: saved.r,
                g: saved.g,
                b: saved.b,
                a: saved.a,
            },
            opacity,
        })
}

/// The values each layer of an expansion takes from the variables it binds, in the modes it is
/// in, as the reader's document binding passes give them. A layer without bindings is left out.
pub fn bound_values(
    document: &Document,
    expansion: &Expansion<'_>,
    variables: &Variables,
) -> open_pencil_fig::Result<Vec<LayerValues>> {
    let properties = document.properties(expansion)?;
    let records = &document.index.records;
    let ids = &document.index.ids;
    let mut layers = Vec::with_capacity(expansion.occurrences.len());
    for (occurrence, placed) in expansion.occurrences.iter_enumerated() {
        let record = properties.of(occurrence)?;
        let mut overrides = Vec::new();
        let mut derived_size = false;
        let mut layout_scale = 1.0;
        let mut units: HashMap<Field, f64> = HashMap::new();
        for step in properties.steps(occurrence)? {
            match step {
                Step::Scale { factor, .. } => {
                    layout_scale *= factor;
                    for (field, unit) in &mut units {
                        if !matches!(field, Field::Opacity | Field::Rotation) {
                            *unit *= factor;
                        }
                    }
                }
                Step::Layer(layer) if layer.target == occurrence => match layer.source {
                    Source::Record(at) => {
                        if let Some(entry) = properties.entry(layer.source)? {
                            let own_scale = f64::from(records[at].scale);
                            units.extend(declared_units(&entry, own_scale));
                        }
                    }
                    Source::Override(_) => {
                        if let Some(entry) = properties.entry(layer.source)? {
                            units.extend(declared_units(&entry, 1.0));
                            if records[expansion.occurrences[layer.owner].record].ty == ids.instance
                            {
                                overrides.extend(
                                    overridden_fields(&entry)
                                        .into_iter()
                                        .map(|field| (layer.owner, field)),
                                );
                            }
                        }
                    }
                    Source::Derived(_) => {
                        derived_size |= properties
                            .entry(layer.source)?
                            .is_some_and(|entry| entry.size().is_some());
                    }
                    Source::Bound(at) => {
                        // Visibility a component property assignment sets is the nearest
                        // instance's override.
                        let assigned = expansion.bound[at as usize]
                            .visible
                            .is_some_and(|(_, rank)| rank != u32::MAX);
                        if assigned {
                            let mut above = placed.parent;
                            while above != OccurrenceId::NONE {
                                let at = &expansion.occurrences[above];
                                if records[at.record].ty == ids.instance {
                                    overrides.push((above, Overridden::Visible));
                                    break;
                                }
                                above = at.parent;
                            }
                        }
                    }
                    _ => {}
                },
                _ => {}
            }
        }
        layers.push(Layer {
            modes: record
                .variable_mode_by_set_map()
                .and_then(|map| map.entries.as_ref())
                .into_iter()
                .flatten()
                .filter_map(|entry| {
                    let set = entry.variable_set_id.as_ref()?.guid.as_ref()?;
                    Some((guid_id(set), guid_id(entry.variable_mode_id.as_ref()?)))
                })
                .collect(),
            instance: record.r#type() == Some(&NodeType::Instance),
            text: record.r#type() == Some(&NodeType::Text),
            bindings: bindings(&record),
            parent: placed.parent,
            record,
            overrides,
            source: placed.record,
            expands: (placed.component != RecordId::NONE).then_some(placed.component),
            derived_size,
            layout_scale,
            units,
        });
    }
    let passes = Passes {
        document,
        variables,
        records: RefCell::default(),
        under: RefCell::default(),
        laid_out: RefCell::default(),
        layers,
    };
    let mut layer_values = Vec::new();
    for occurrence in expansion.occurrences.keys() {
        let mut values = Vec::new();
        passes.numbers(occurrence, &mut values);
        passes.text_style(occurrence, &mut values);
        passes.paints(occurrence, &mut values);
        passes.effects(occurrence, &mut values);
        passes.texts_and_visibility(occurrence, &mut values);
        if !values.is_empty() {
            layer_values.push(LayerValues { occurrence, values });
        }
    }
    Ok(layer_values)
}
