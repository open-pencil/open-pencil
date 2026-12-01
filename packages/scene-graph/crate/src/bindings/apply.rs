//! A layer's bound values written into its record, for consumers that read records rather than
//! scene graph layers, as Figler's effective records did.

use open_pencil_fig::model::{self, NodeChange, Number, NumberUnits};

use super::fields::{EffectProperty, Field, PaintList, Target};
use super::passes::BoundValue;
use crate::variables::Color;

fn kiwi_color(color: Color) -> model::Color {
    model::Color {
        r: color.r,
        g: color.g,
        b: color.b,
        a: color.a,
    }
}

/// The record's effects that the scene graph models, by the index bindings name them by.
fn modeled_effect(record: &mut NodeChange, index: usize) -> Option<&mut model::Effect> {
    record
        .effects_mut()?
        .iter_mut()
        .filter(|effect| {
            let ty = serde_json::to_value(&effect.r#type)
                .ok()
                .and_then(|name| name.as_str().map(str::to_owned))
                .unwrap_or_default();
            matches!(
                ty.as_str(),
                "DROP_SHADOW"
                    | "INNER_SHADOW"
                    | "FOREGROUND_BLUR"
                    | "BACKGROUND_BLUR"
                    | "GLASS"
                    | "NOISE"
                    | "GRAIN"
            )
        })
        .nth(index)
}

fn set_number(record: &mut NodeChange, field: Field, value: f64) {
    match field {
        Field::Opacity => record.set_opacity(Some(value)),
        Field::Width | Field::Height => {
            if let Some(size) = record.size_mut() {
                if field == Field::Width {
                    size.x = value;
                } else {
                    size.y = value;
                }
            }
        }
        // A position is the matrix's translation only where the layer is not rotated.
        Field::X | Field::Y => {
            if let Some(transform) = record.transform_mut()
                && transform.m01 == 0.0
                && transform.m10 == 0.0
            {
                if field == Field::X {
                    transform.m02 = value;
                } else {
                    transform.m12 = value;
                }
            }
        }
        Field::CornerRadius => record.set_corner_radius(Some(value)),
        Field::TopLeftRadius => record.set_rectangle_top_left_corner_radius(Some(value)),
        Field::TopRightRadius => record.set_rectangle_top_right_corner_radius(Some(value)),
        Field::BottomLeftRadius => record.set_rectangle_bottom_left_corner_radius(Some(value)),
        Field::BottomRightRadius => record.set_rectangle_bottom_right_corner_radius(Some(value)),
        Field::StrokeWeight => record.set_stroke_weight(Some(value)),
        Field::BorderTopWeight => record.set_border_top_weight(Some(value)),
        Field::BorderBottomWeight => record.set_border_bottom_weight(Some(value)),
        Field::BorderLeftWeight => record.set_border_left_weight(Some(value)),
        Field::BorderRightWeight => record.set_border_right_weight(Some(value)),
        Field::ItemSpacing => record.set_stack_spacing(Some(value)),
        Field::PaddingLeft => record.set_stack_horizontal_padding(Some(value)),
        Field::PaddingTop => record.set_stack_vertical_padding(Some(value)),
        Field::PaddingRight => record.set_stack_padding_right(Some(value)),
        Field::PaddingBottom => record.set_stack_padding_bottom(Some(value)),
        Field::CounterAxisSpacing => record.set_stack_counter_spacing(Some(value)),
        Field::GridRowGap => record.set_grid_row_gap(Some(value)),
        Field::GridColumnGap => record.set_grid_column_gap(Some(value)),
        Field::FontSize => record.set_font_size(Some(value)),
        // A rotation, a size limit, and a weight have no one field a number sets.
        _ => {}
    }
}

/// Writes the values a layer's bindings give it into its record: the fields, paint colors, and
/// effect properties the scene graph would show.
pub fn apply(record: &mut NodeChange, values: &[(Target, BoundValue)]) {
    for (target, value) in values {
        match (*target, value) {
            (Target::Field(Field::Visible), BoundValue::Boolean(visible)) => {
                record.set_visible(Some(*visible));
            }
            (Target::Field(Field::Text), BoundValue::Text(text)) => {
                let mut data = record.text_data().cloned().unwrap_or_default();
                if data.characters.as_deref() != Some(text.as_str()) {
                    data.characters = Some(text.clone());
                    record.set_text_data(Some(data));
                    // The layout Figma saved was for the old characters.
                    record.set_derived_text_data(None);
                }
            }
            (Target::Field(field), BoundValue::Length { value, .. }) => {
                let length = Some(Number {
                    value: *value,
                    units: NumberUnits::Pixels,
                });
                match field {
                    Field::LineHeight => record.set_line_height(length),
                    Field::LetterSpacing => record.set_letter_spacing(length),
                    _ => {}
                }
            }
            (Target::Field(field), BoundValue::Number(value)) => set_number(record, field, *value),
            (Target::Paint { list, index }, BoundValue::Paint { color, opacity }) => {
                let paints = match list {
                    PaintList::Fills => record.fill_paints_mut(),
                    PaintList::Strokes => record.stroke_paints_mut(),
                };
                if let Some(paint) = paints.and_then(|paints| paints.get_mut(index)) {
                    paint.color = Some(kiwi_color(*color));
                    paint.opacity = Some(*opacity);
                }
            }
            (Target::Effect { index, property }, value) => {
                let Some(effect) = modeled_effect(record, index) else {
                    continue;
                };
                match (property, value) {
                    (EffectProperty::Color, BoundValue::Color(color)) => {
                        effect.color = Some(kiwi_color(*color));
                    }
                    (EffectProperty::Radius, BoundValue::Number(radius)) => {
                        effect.radius = Some(*radius);
                    }
                    (EffectProperty::Spread, BoundValue::Number(spread)) => {
                        effect.spread = Some(*spread);
                    }
                    (EffectProperty::OffsetX, BoundValue::Number(x)) => {
                        effect
                            .offset
                            .get_or_insert(model::Vector { x: 0.0, y: 0.0 })
                            .x = *x;
                    }
                    (EffectProperty::OffsetY, BoundValue::Number(y)) => {
                        effect
                            .offset
                            .get_or_insert(model::Vector { x: 0.0, y: 0.0 })
                            .y = *y;
                    }
                    _ => {}
                }
            }
            _ => {}
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn writes_fields_paints_and_text_into_the_record() {
        let mut record = NodeChange::default();
        record.set_size(Some(model::Vector { x: 10.0, y: 10.0 }));
        record.set_fill_paints(Some(vec![model::Paint::default()]));
        record.set_text_data(Some(model::TextData {
            characters: Some("old".to_owned()),
            ..Default::default()
        }));
        apply(
            &mut record,
            &[
                (Target::Field(Field::Width), BoundValue::Number(24.0)),
                (Target::Field(Field::PaddingLeft), BoundValue::Number(8.0)),
                (Target::Field(Field::Opacity), BoundValue::Number(0.5)),
                (
                    Target::Field(Field::LineHeight),
                    BoundValue::Length {
                        value: 20.0,
                        unit: "PIXELS",
                    },
                ),
                (
                    Target::Paint {
                        list: PaintList::Fills,
                        index: 0,
                    },
                    BoundValue::Paint {
                        color: Color {
                            r: 0.0,
                            g: 0.0,
                            b: 1.0,
                            a: 1.0,
                        },
                        opacity: 0.5,
                    },
                ),
                (
                    Target::Field(Field::Text),
                    BoundValue::Text("new".to_owned()),
                ),
            ],
        );
        assert_eq!(
            record.size().map(|size| (size.x, size.y)),
            Some((24.0, 10.0))
        );
        assert_eq!(record.stack_horizontal_padding(), Some(8.0));
        assert_eq!(record.opacity(), Some(0.5));
        assert_eq!(record.line_height().map(|length| length.value), Some(20.0));
        let paint = &record.fill_paints().unwrap()[0];
        assert_eq!(paint.color.as_ref().map(|color| color.b), Some(1.0));
        assert_eq!(paint.opacity, Some(0.5));
        assert_eq!(
            record
                .text_data()
                .and_then(|text| text.characters.as_deref()),
            Some("new")
        );
    }
}
