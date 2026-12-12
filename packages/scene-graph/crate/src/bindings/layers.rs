//! What the binding passes read of each occurrence of an expanded page: its record and the
//! bindings it carries, the modes it sets, the fields instances override on it, and the units its
//! numeric bindings record, from the layer steps that build it.

use std::collections::HashMap;
use std::rc::Rc;

use open_pencil_fig::Document;
use open_pencil_fig::expand::{Expansion, OccurrenceId, Source, Step};
use open_pencil_fig::index::RecordId;
use open_pencil_fig::model::{NodeChange, NodeType};
use open_pencil_fig::properties::Properties;

use super::fields::{Field, PaintList};
use super::read::{Bindings, bindings, declared_units};
use crate::records::modes_set;
use crate::variables::Id;

/// A field an instance overrides on a layer of its expansion, which its binding then leaves.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(super) enum Overridden {
    Size,
    Visible,
    Text,
    Paints(PaintList),
}

/// What the passes read of one occurrence.
pub(super) struct Layer {
    pub(super) record: Rc<NodeChange>,
    pub(super) parent: OccurrenceId,
    pub(super) instance: bool,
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
    /// The scale of the instances it is inside, multiplied.
    pub(super) layout_scale: f64,
    /// The units each numeric binding records, scaled with the instances around it.
    pub(super) units: HashMap<Field, f64>,
    pub(super) bindings: Bindings,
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
    // A text claim is one that carries characters.
    if entry
        .text_data()
        .is_some_and(|text| text.characters.is_some())
    {
        fields.push(Overridden::Text);
    }
    for list in PaintList::ALL {
        if list.of(entry).is_some() {
            fields.push(Overridden::Paints(list));
        }
    }
    fields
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
            modes: modes_set(&record).unwrap_or_default(),
            instance: record.r#type() == Some(&NodeType::Instance),
            text: is_text(&record),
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
    Ok(layers)
}
