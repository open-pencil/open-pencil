//! What a page's layers take from the variables they bind, as the reader's document binding
//! passes give it once the layers exist (`applyDocument*Bindings` in
//! `packages/fig/src/document/bindings/`), in their order: bound numbers, the values a text's
//! style binds, the colors of paints an instance copies from its component, effects, and
//! visibility and text.

use open_pencil_fig::Document;
use open_pencil_fig::expand::{Expansion, OccurrenceId};
use open_pencil_fig::model::{Paint, StyleType};
use open_pencil_fig::properties::{Properties, scaled_length, scaled_through};
use serde::Serialize;

use super::context::Context;
use super::fields::{EffectProperty, Field, Target};
use super::layers::{Overridden, layers};
use super::read::{is_unit, text_style_bindings};
use crate::variables::text::{variable_text, variable_truthy};
use crate::variables::{Color, Literal, Variables};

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

impl Context<'_> {
    /// Bound numbers in the mode of each variable's collection, in scene units
    /// (`applyDocumentLayoutBindings`).
    fn numbers(&self, occurrence: OccurrenceId, values: &mut Vec<(Target, BoundValue)>) {
        let layer = self.layer(occurrence);
        let sizes_overridden = self.overridden_in_instance(occurrence, Overridden::Size);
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
            // Each collection an alias reaches resolves in the mode the layer is in for it.
            let Some(Literal::Number(value)) = self.resolve_for(occurrence, &binding.variable)
            else {
                continue;
            };
            let value = if field == Field::Opacity {
                BoundValue::Number((value * 0.01).clamp(0.0, 1.0))
            } else {
                // A bound length takes each instance's scale in turn, innermost first, as Figma
                // scales it unbound; the unit, such as an expression's multiplier, comes first.
                let value = match (layer.units.get(&field), field) {
                    (Some(unit), _) => {
                        scaled_through(scaled_length(value, unit.unit), &unit.scales)
                    }
                    (None, Field::Rotation) => value,
                    (None, _) => scaled_through(value, &layer.scales),
                };
                if field.is_text_length() {
                    BoundValue::Length {
                        value,
                        unit: "PIXELS",
                    }
                } else {
                    BoundValue::Number(value)
                }
            };
            let follower = match value {
                BoundValue::Number(size) => {
                    self.size_following_locked_ratio(occurrence, field, size)
                }
                _ => None,
            };
            values.push((binding.target, value));
            if let Some((follower, size)) = follower {
                values.push((Target::Field(follower), BoundValue::Number(size)));
            }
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
            .and_then(|guid| index.find_guid(guid))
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
            let value = if field.is_text_style_length() {
                scaled_through(value, &layer.scales)
            } else {
                value
            };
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

    /// The colors of bound paints of an instance and the layers inside it, overridden ones too,
    /// in the instance's own modes (`applyDocumentPaintBindings`). Other bound paints keep the
    /// colors Figma saved.
    fn paints(&self, occurrence: OccurrenceId, values: &mut Vec<(Target, BoundValue)>) {
        let layer = self.layer(occurrence);
        for binding in &layer.bindings {
            let Target::Paint { list, index } = binding.target else {
                continue;
            };
            if !self.in_instance(occurrence) {
                continue;
            }
            let Some(paint) = list.of(&layer.record).and_then(|paints| paints.get(index)) else {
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
                    // A bare variable has no constant to hold the instance's scale.
                    let constant = if is_unit(binding.multiplier) {
                        1.0
                    } else {
                        binding.multiplier / layer.scale_in_effects
                    };
                    let constant = if is_unit(constant) { 1.0 } else { constant };
                    let length = scaled_through(scaled_length(length, constant), &layer.scales);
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
    properties: &Properties<'_>,
    variables: &Variables,
) -> open_pencil_fig::Result<Vec<LayerValues>> {
    let layers = layers(document, expansion, properties)?;
    let passes = Context::new(document, variables, properties, layers);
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
