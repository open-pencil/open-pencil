//! The variables a record binds its layer's fields, paints, and effects to
//! (`extractBoundVariables` in `packages/fig/src/node-change/plugin-data.ts`).

use std::collections::BTreeMap;

use open_pencil_fig::model::{
    NodeChange, StyleType, VariableDataMapEntry, VariableField, VariableResolvedDataType,
};
use serde::Serialize;

use super::plugin_data;
use crate::bindings::{
    Field, OPACITY_UNIT, PaintList, Scales, Target, bindings, consumption_entries, is_unit,
    named_variable, names_variable,
};
use crate::records::Entries;

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BoundFields {
    /// The variable each field takes its value from, by the field's key, such as `fills/0/color`.
    pub bound_variables: Entries,
    /// What each bound number is multiplied by to give the field's value.
    pub variable_binding_scales: BTreeMap<String, f64>,
    pub variable_assignment_scales: BTreeMap<String, f64>,
    /// The constants other than 1 the record saves its effects' bindings with, which the scale Figma
    /// saved into them divides.
    #[serde(skip)]
    effect_constants: BTreeMap<String, f64>,
}

/// The fields an entry speaks for: a layer's, and for a text style the face and paragraph fields
/// too. `FONT_STYLE` stands for the face whether it binds by style or by weight, and the first is
/// the one it binds.
fn entry_fields(entry: &VariableDataMapEntry, text_style: bool) -> Vec<&'static str> {
    let Some(kiwi) = &entry.variable_field else {
        return Vec::new();
    };
    if let Some(field) = Field::from_kiwi(kiwi) {
        return vec![field.name()];
    }
    match kiwi {
        _ if !text_style => Vec::new(),
        VariableField::FontStyle => {
            let weight = entry.variable_data.as_deref().is_some_and(|data| {
                data.resolved_data_type == Some(VariableResolvedDataType::Float)
            });
            if weight {
                vec!["fontWeight", "fontStyle"]
            } else {
                vec!["fontStyle", "fontWeight"]
            }
        }
        VariableField::ParagraphSpacing => vec!["paragraphSpacing"],
        VariableField::ParagraphIndent => vec!["paragraphIndent"],
        _ => Vec::new(),
    }
}

/// Whether the record's own paints or effects decide a saved binding. An instance's copy pairs its
/// component's plugin data with paints or effects an override set, so the plugin data can name a
/// binding they dropped.
fn decided_by_paints(record: &NodeChange, key: &str) -> bool {
    let mut parts = key.split('/');
    let (Some(list), Some(index), Some(property), None) =
        (parts.next(), parts.next(), parts.next(), parts.next())
    else {
        return false;
    };
    if index.is_empty() || !index.bytes().all(|digit| digit.is_ascii_digit()) {
        return false;
    }
    match (list, property) {
        ("fills", "color") => PaintList::Fills.of(record).is_some(),
        ("strokes", "color") => PaintList::Strokes.of(record).is_some(),
        ("effects", "color" | "radius" | "spread" | "offsetX" | "offsetY") => {
            record.effects().is_some()
        }
        _ => false,
    }
}

impl BoundFields {
    pub(super) fn of(record: &NodeChange) -> Self {
        let text_style = record.style_type() == Some(&StyleType::Text);
        let mut bound: Entries = plugin_data::json(record, "boundVariables")
            .and_then(plugin_data::texts)
            .unwrap_or_default();
        bound.retain(|key, _| !decided_by_paints(record, key));
        for entry in consumption_entries(record) {
            let fields = entry_fields(entry, text_style);
            let Some(field) = fields.first() else {
                continue;
            };
            let variable = entry.variable_data.as_deref().and_then(named_variable);
            if variable.is_some() || !names_variable(entry) {
                bound.retain(|key, _| !fields.contains(&key.as_str()));
            }
            if let Some(variable) = variable {
                bound.insert((*field).to_owned(), variable);
            }
        }
        let own = bindings(record);
        bound.extend(
            own.iter()
                .filter(|binding| !matches!(binding.target, Target::Field(_)))
                .map(|binding| (binding.target.key(), binding.variable.clone())),
        );
        let effect_constants = own
            .iter()
            .filter(|binding| {
                matches!(binding.target, Target::Effect { .. }) && !is_unit(binding.multiplier)
            })
            .map(|binding| (binding.target.key(), binding.multiplier))
            .collect();
        Self {
            effect_constants,
            bound_variables: bound,
            variable_binding_scales: own
                .iter()
                .filter_map(|binding| {
                    let scale = match binding.target {
                        Target::Field(Field::Opacity) => binding.multiplier * OPACITY_UNIT,
                        Target::Field(field) if field.is_numeric() => binding.multiplier,
                        Target::Effect { .. } if !is_unit(binding.multiplier) => binding.multiplier,
                        _ => return None,
                    };
                    Some((binding.target.key(), scale))
                })
                .collect(),
            variable_assignment_scales: BTreeMap::new(),
        }
    }

    /// Takes the scales the layer's place in its instances gives its bindings.
    pub(super) fn scale(&mut self, scales: &Scales) {
        self.variable_binding_scales = self
            .effect_constants
            .iter()
            .map(|(key, constant)| (key.clone(), scales.effect(*constant)))
            .filter(|(_, scale)| !is_unit(*scale))
            .collect();
        for field in Field::NUMERIC {
            if self.bound_variables.contains_key(field.name()) {
                let key = field.name().to_owned();
                self.variable_binding_scales
                    .insert(key, scales.binding(field));
            }
        }
        self.variable_assignment_scales = scales
            .assignments()
            .map(|(field, scale)| (field.name().to_owned(), scale))
            .collect();
    }
}
