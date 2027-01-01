//! What a page's layers take from the variables they bind, as the reader's document binding
//! passes give it once the layers exist (`applyDocument*Bindings` in
//! `packages/fig/src/document/bindings/`), in their order: bound numbers, the values a text's
//! style binds, the colors of paints an instance copies from its component, effects, and
//! visibility and text.

use std::borrow::Cow;

use open_pencil_fig::Blobs;
use open_pencil_fig::expand::OccurrenceId;
use open_pencil_fig::model::{GUID, NodeChange, Paint, StyleType};
use open_pencil_fig::properties::{Properties, scaled_length, scaled_through};
use serde::Serialize;
use typed_index_collections::TiVec;

use super::context::Context;
use super::fields::{EffectProperty, Field, Target};
use super::layers::{Overridden, layers};
use super::locked_ratio::saved_side;
use super::read::{bindings, is_unit, text_style_bindings};
use super::scales::{OPACITY_UNIT, Scales};
use crate::convert::saved_path_box;
use crate::records::id_of;
use crate::variables::text::{variable_text, variable_truthy};
use crate::variables::{Color, Id, Literal, Variables};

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

/// A text style's bindings of its fields, or a range's own of its font, with their values.
type FieldValues = Vec<(Field, BoundValue)>;

/// How far a 32-bit size in a file may be from the number it was saved from.
const SIZE_NOISE: f64 = 1e-3;

/// Whether a side stays as it was, but for how a file saves it.
pub(crate) fn same_size(before: f64, after: f64) -> bool {
    (after - before).abs() < SIZE_NOISE
}

/// The size one binding gives a layer: the side it is on, and the other where a locked ratio has it
/// follow.
#[derive(Debug, Clone, Copy, Default, PartialEq)]
pub struct BoundSize {
    pub width: Option<f64>,
    pub height: Option<f64>,
}

impl BoundSize {
    fn set(&mut self, field: Field, value: f64) {
        if field == Field::Width {
            self.width = Some(value);
        } else {
            self.height = Some(value);
        }
    }
}

/// What a layer keeps when the frame it is in takes another size, rather than follow its
/// constraints. A side a binding sets is kept until that binding resizes the layer in turn, unless
/// it gives the size the layer already has.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq)]
pub struct Kept {
    pub width: bool,
    pub height: bool,
    /// Its whole place, and so everything in it, as Figma saved it.
    pub place: bool,
}

/// What one layer takes from the variables it, its text style, and the styles of its text's ranges
/// bind.
#[derive(Debug, Clone, PartialEq)]
pub struct LayerValues {
    pub occurrence: OccurrenceId,
    /// The sizes its bindings give it, in the order they resize it.
    pub sizes: Vec<BoundSize>,
    pub kept: Kept,
    /// The other values its own bindings give, by target, in the order they apply.
    pub values: Vec<(Target, BoundValue)>,
    /// The values its text style's bindings give, over its own of the same fields.
    pub text_style: FieldValues,
    /// The values the styles of ranges of its text give those ranges, by style, one for each style
    /// the document holds.
    pub range_styles: Vec<(Id, FieldValues)>,
    /// The font families and styles that ranges of its text bind themselves, by variable.
    pub range_fonts: Vec<(Id, String)>,
    pub scales: Scales,
}

impl LayerValues {
    /// The values the layer itself shows, a later one of a target over an earlier one.
    pub fn shown(&self) -> impl Iterator<Item = (Target, Cow<'_, BoundValue>)> {
        let sizes = self.sizes.iter().flat_map(|size| {
            let sides = [(Field::Width, size.width), (Field::Height, size.height)];
            sides.into_iter().filter_map(|(field, side)| {
                Some((Target::Field(field), Cow::Owned(BoundValue::Number(side?))))
            })
        });
        let own = self.values.iter();
        let own = own.map(|(target, value)| (*target, Cow::Borrowed(value)));
        let styled = self.text_style.iter();
        let styled = styled.map(|(field, value)| (Target::Field(*field), Cow::Borrowed(value)));
        sizes.chain(own).chain(styled)
    }
}

impl Context<'_> {
    /// The side a size binding's value is compared with: for a text on a path, its path's box's,
    /// which OpenPencil saves apart from the box it grew to the lettering (`boundSide`).
    fn bound_side(&self, record: &NodeChange, field: Field) -> f64 {
        match saved_path_box(record, self.blobs) {
            Some(path) if field == Field::Width => path.width,
            Some(path) => path.height,
            None => saved_side(record, field),
        }
    }

    /// Bound numbers in the mode of each variable's collection, in scene units
    /// (`applyDocumentLayoutBindings`).
    fn numbers(&self, occurrence: OccurrenceId, bound: &mut LayerValues) {
        let layer = self.layer(occurrence);
        let sizes_overridden = self.overridden_in_instance(occurrence, Overridden::Size);
        let size_saved = self.saved_size(occurrence);
        bound.kept = Kept {
            width: size_saved,
            height: size_saved,
            place: layer.derived_placement,
        };
        for binding in &layer.bindings {
            let Target::Field(field) = binding.target else {
                continue;
            };
            if !field.is_numeric() {
                continue;
            }
            let kept_side = match field {
                Field::Width => Some(&mut bound.kept.width),
                Field::Height => Some(&mut bound.kept.height),
                _ => None,
            };
            let is_size = kept_side.is_some();
            if let Some(kept) = kept_side {
                *kept = true;
                if sizes_overridden || size_saved {
                    continue;
                }
            }
            // Each collection an alias reaches resolves in the mode the layer is in for it.
            let Some(Literal::Number(value)) = self.resolve_for(occurrence, &binding.variable)
            else {
                continue;
            };
            let value = if field == Field::Opacity {
                (value * OPACITY_UNIT).clamp(0.0, 1.0)
            } else {
                // A bound length takes each instance's scale in turn, innermost first, as Figma
                // scales it unbound; the unit, such as an expression's multiplier, comes first.
                match (layer.units.get(&field), field) {
                    (Some(unit), _) => {
                        scaled_through(scaled_length(value, unit.unit), &unit.scales)
                    }
                    (None, Field::Rotation) => value,
                    (None, _) => scaled_through(value, &layer.scales),
                }
            };
            if !is_size {
                let value = field_value(field, value);
                bound.values.push((binding.target, value));
                continue;
            }
            if same_size(self.bound_side(&layer.record, field), value) {
                if field == Field::Width {
                    bound.kept.width = false;
                } else {
                    bound.kept.height = false;
                }
                continue;
            }
            let mut size = BoundSize::default();
            size.set(field, value);
            if let Some((follower, follows)) =
                self.size_following_locked_ratio(occurrence, field, value)
            {
                size.set(follower, follows);
            }
            bound.sizes.push(size);
        }
    }

    /// The font family or style a variable names in the modes of a text (`boundFace`).
    fn font(&self, occurrence: OccurrenceId, variable: &str) -> Option<String> {
        match self.resolve_for(occurrence, variable)? {
            Literal::String(name) if !name.is_empty() => Some(name),
            _ => None,
        }
    }

    /// What a text style binds, resolved in the modes of a text using it, its lengths scaled with
    /// the instance the text is in (`resolvedTextStyleBindings`); `None` for a style the document
    /// does not hold.
    fn style_values(&self, occurrence: OccurrenceId, style: &GUID) -> Option<FieldValues> {
        let style = self.record(self.document.index.find_guid(style)?);
        if style.style_type() != Some(&StyleType::Text) {
            return None;
        }
        let bound = text_style_bindings(&style);
        let values = bound.iter().filter_map(|binding| {
            let Target::Field(field) = binding.target else {
                return None;
            };
            if field.is_font() {
                let name = self.font(occurrence, &binding.variable)?;
                return Some((field, BoundValue::Text(name)));
            }
            if !field.is_numeric() {
                return None;
            }
            let Literal::Number(value) = self.resolve_for(occurrence, &binding.variable)? else {
                return None;
            };
            let value = if field.is_text_style_length() {
                scaled_through(value, &self.layer(occurrence).scales)
            } else {
                value
            };
            value
                .is_finite()
                .then(|| (field, field_value(field, value)))
        });
        Some(values.collect())
    }

    /// What the style of a text binds, and what the styles of its ranges do
    /// (`applyDocumentTextStyleBindings`), with the fonts the text and its ranges bind
    /// (`applyDocumentValueBindings`). While a text uses a style the document holds, its own
    /// bindings of fonts wait, and a font an instance overrides keeps its own.
    fn text_styles(&self, occurrence: OccurrenceId, bound: &mut LayerValues) {
        let layer = self.layer(occurrence);
        if !layer.text {
            return;
        }
        let used = |record: &NodeChange| record.style_id_for_text()?.guid.clone();
        let font_overridden = self.overridden_in_instance(occurrence, Overridden::Font);
        let styled = used(&layer.record).and_then(|style| self.style_values(occurrence, &style));
        if let Some(mut values) = styled {
            values.retain(|(field, _)| !(font_overridden && field.is_font()));
            bound.text_style = values;
        } else if !font_overridden {
            let own = layer.bindings.iter().filter_map(|binding| {
                let Target::Field(field) = binding.target else {
                    return None;
                };
                let name = field
                    .is_font()
                    .then(|| self.font(occurrence, &binding.variable))??;
                Some((binding.target, BoundValue::Text(name)))
            });
            bound.values.extend(own);
        }
        let ranges = layer
            .record
            .text_data()
            .and_then(|text| text.style_override_table.as_ref());
        for range in ranges.into_iter().flatten() {
            for binding in &bindings(range) {
                let variable = &binding.variable;
                if !matches!(binding.target, Target::Field(field) if field.is_font())
                    || bound.range_fonts.iter().any(|(known, _)| known == variable)
                {
                    continue;
                }
                let name = self.font(occurrence, variable);
                bound
                    .range_fonts
                    .extend(name.map(|name| (variable.clone(), name)));
            }
            let Some(style) = used(range) else {
                continue;
            };
            let id = id_of(&style);
            if bound.range_styles.iter().any(|(known, _)| *known == id) {
                continue;
            }
            let values = self.style_values(occurrence, &style);
            bound.range_styles.extend(values.map(|values| (id, values)));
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

/// A bound number as its field holds it.
fn field_value(field: Field, value: f64) -> BoundValue {
    if field.is_text_length() {
        BoundValue::Length {
            value,
            unit: "PIXELS",
        }
    } else {
        BoundValue::Number(value)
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

/// What each layer of an expansion takes from the variables bound on it, in the modes it is in, as
/// the reader's document binding passes give it. `blobs` are the document's.
pub fn bound_values(
    properties: &Properties<'_>,
    variables: &Variables,
    blobs: &Blobs<'_>,
) -> open_pencil_fig::Result<TiVec<OccurrenceId, LayerValues>> {
    let layers = layers(properties)?;
    let passes = Context::new(properties.records(), variables, blobs, layers);
    let occurrences = properties.expansion().occurrences.keys();
    let values = occurrences.map(|occurrence| {
        let mut bound = LayerValues {
            occurrence,
            sizes: Vec::new(),
            kept: Kept::default(),
            values: Vec::new(),
            text_style: Vec::new(),
            range_styles: Vec::new(),
            range_fonts: Vec::new(),
            scales: Scales::of(passes.layer(occurrence)),
        };
        passes.numbers(occurrence, &mut bound);
        passes.text_styles(occurrence, &mut bound);
        passes.paints(occurrence, &mut bound.values);
        passes.effects(occurrence, &mut bound.values);
        passes.texts_and_visibility(occurrence, &mut bound.values);
        bound
    });
    Ok(values.collect())
}
