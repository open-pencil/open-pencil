//! What the binding passes read of each occurrence of an expanded page: its record and the
//! bindings it carries, the modes it sets, the fields instances override on it, and the units its
//! numeric bindings record, from the layer steps that build it.

use std::collections::HashMap;
use std::rc::Rc;

use open_pencil_fig::Document;
use open_pencil_fig::expand::{
    Expansion, Layer as Applied, OccurrenceFlags, OccurrenceId, Source, Step,
};
use open_pencil_fig::index::RecordId;
use open_pencil_fig::model::{NodeChange, NodeField, NodeType};
use open_pencil_fig::properties::{Properties, keeps};

use super::fields::Field;
use super::read::{Bindings, bindings, declared_units};
use crate::records::modes_set;
use crate::variables::Id;

/// A field an instance overrides on a layer of its expansion, which its binding then leaves.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(super) enum Overridden {
    Size,
    Visible,
    Text,
    /// The family, style, weight, and slant, which a record names together.
    Font,
}

/// What the passes read of one occurrence.
pub(super) struct Layer {
    pub(super) record: Rc<NodeChange>,
    pub(super) parent: OccurrenceId,
    pub(super) instance: bool,
    /// Whether the instance shows another component than the one its record names.
    pub(super) swapped: bool,
    pub(super) text: bool,
    /// The modes the layer's own record sets, by collection.
    pub(super) modes: Vec<(Id, Id)>,
    /// The fields instances override on it, each with the instance overriding it.
    pub(super) overrides: Vec<(OccurrenceId, Overridden)>,
    /// The record it places, and the component it expands, if any.
    pub(super) source: RecordId,
    pub(super) expands: Option<RecordId>,
    /// A width and height Figma saved for it in derived data, which its bindings leave.
    pub(super) derived_size: bool,
    /// Whether that data says where it is, too.
    pub(super) derived_placement: bool,
    /// The scales of the instances it is inside, innermost first.
    pub(super) scales: Vec<f64>,
    /// The unit each numeric binding records, with the scales of the instances it takes.
    pub(super) units: HashMap<Field, Unit>,
    pub(super) bindings: Bindings,
    /// The instance's own scale, where the effects it shows are ones it wrote: Figma saves that
    /// scale into their bindings' constants, and the layer's scales apply it again.
    pub(super) scale_in_effects: f64,
}

/// The unit a numeric binding declares, such as an expression's multiplier, and the scales of the
/// instances applied after it was declared, innermost first. A binding an instance declares on a
/// layer inside it is in that instance's component's units, so it takes only the scales of that
/// instance and those outside it.
#[derive(Debug, Clone, PartialEq)]
pub(super) struct Unit {
    pub(super) unit: f64,
    pub(super) scales: Vec<f64>,
}

impl Unit {
    fn declared(unit: f64) -> Self {
        Self {
            unit,
            scales: Vec::new(),
        }
    }
}

/// The units a step's entry declares, before any scale is applied to them.
fn declared(entry: &NodeChange, own_scale: f64) -> impl Iterator<Item = (Field, Unit)> {
    let units = declared_units(entry, own_scale).into_iter();
    units.map(|(field, unit)| (field, Unit::declared(unit)))
}

/// The nearest instance an occurrence is in.
fn instance_around(
    document: &Document,
    expansion: &Expansion<'_>,
    occurrence: OccurrenceId,
) -> Option<OccurrenceId> {
    let mut above = expansion.occurrences[occurrence].parent;
    while above != OccurrenceId::NONE {
        let at = &expansion.occurrences[above];
        if document.index.records[at.record].ty == document.index.ids.instance {
            return Some(above);
        }
        above = at.parent;
    }
    None
}

pub(super) fn is_text(record: &NodeChange) -> bool {
    matches!(record.r#type(), Some(NodeType::Text | NodeType::TextPath))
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
    if entry.font_name().is_some() {
        fields.push(Overridden::Font);
    }
    // A text claim is one that carries characters.
    if entry
        .text_data()
        .is_some_and(|text| text.characters.is_some())
    {
        fields.push(Overridden::Text);
    }
    fields
}

/// Whether a layer applies the bindings its entry declares.
fn declares_bindings(layer: &Applied) -> bool {
    keeps(layer, NodeField::VariableConsumptionMap)
        || keeps(layer, NodeField::ParameterConsumptionMap)
}

/// Each occurrence of an expansion as the passes read it, by occurrence.
pub(super) fn layers(
    document: &Document,
    expansion: &Expansion<'_>,
    properties: &Properties<'_>,
) -> open_pencil_fig::Result<Vec<Layer>> {
    let records = &document.index.records;
    let ids = &document.index.ids;
    let mut layers = Vec::with_capacity(expansion.occurrences.len());
    for (occurrence, placed) in expansion.occurrences.iter_enumerated() {
        let record = properties.of(occurrence)?;
        let mut overrides = Vec::new();
        let (mut derived_size, mut derived_placement) = (false, false);
        let mut scale_in_effects = 1.0;
        let written_scale = || {
            record
                .symbol_data()
                .and_then(|symbol| symbol.uniform_scale_factor)
                .unwrap_or(1.0)
        };
        let mut scales = Vec::new();
        let mut units: HashMap<Field, Unit> = HashMap::new();
        for step in properties.steps(occurrence)? {
            match step {
                Step::Scale { factor, .. } => {
                    scales.push(factor);
                    for (field, unit) in &mut units {
                        if !matches!(field, Field::Opacity | Field::Rotation) {
                            unit.scales.push(factor);
                        }
                    }
                }
                Step::Layer(layer) if layer.target == occurrence => match layer.source {
                    // A replay of the record's placed distances or size declares no binding, so
                    // the units declared before keep the scales applied since.
                    Source::Record(_) if !declares_bindings(&layer) => {}
                    Source::Record(at) => {
                        if let Some(entry) = properties.entry(layer.source)? {
                            let own_scale = f64::from(records[at].scale);
                            if entry.effects().is_some() {
                                scale_in_effects = if at == placed.record {
                                    written_scale()
                                } else {
                                    1.0
                                };
                            }
                            units.extend(declared(&entry, own_scale));
                        }
                    }
                    Source::Override(_) => {
                        if let Some(entry) = properties.entry(layer.source)? {
                            if entry.effects().is_some() {
                                scale_in_effects = written_scale();
                            }
                            units.extend(declared(&entry, 1.0));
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
                        if let Some(entry) = properties.entry(layer.source)? {
                            derived_size |= entry.size().is_some();
                            derived_placement |= entry.transform().is_some();
                        }
                    }
                    Source::Bound(at) => {
                        // Visibility a component property assignment sets is the nearest
                        // instance's override.
                        let assigned = expansion.bound[at as usize]
                            .visible
                            .is_some_and(|(_, rank)| rank != u32::MAX);
                        if assigned {
                            let instance = instance_around(document, expansion, occurrence);
                            overrides.extend(instance.map(|at| (at, Overridden::Visible)));
                        }
                    }
                    _ => {}
                },
                _ => {}
            }
        }
        layers.push(Layer {
            modes: modes_set(&record).unwrap_or_default(),
            instance: record.r#type() == Some(&NodeType::Instance),
            swapped: placed.flags.contains(OccurrenceFlags::SWAPPED),
            text: is_text(&record),
            bindings: bindings(&record),
            parent: placed.parent,
            record,
            overrides,
            source: placed.record,
            expands: (placed.component != RecordId::NONE).then_some(placed.component),
            derived_size,
            derived_placement,
            scale_in_effects,
            scales,
            units,
        });
    }
    Ok(layers)
}
