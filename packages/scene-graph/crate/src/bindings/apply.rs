//! A layer's bound values written into its record, for consumers that read records rather than
//! scene graph layers, as Figler's effective records did.

use std::borrow::Cow;

use open_pencil_fig::model::{self, NodeChange, Number, NumberUnits};

use super::fields::{EffectProperty, Field, Target};
use super::passes::BoundValue;
use crate::records::{UNSIZED_LAYER_SIDE, is_modeled_effect};

/// The record's effects that the scene graph models, by the index bindings name them by.
fn modeled_effect(record: &mut NodeChange, index: usize) -> Option<&mut model::Effect> {
    record
        .effects_mut()?
        .iter_mut()
        .filter(|effect| is_modeled_effect(effect.r#type.as_ref()))
        .nth(index)
}

fn set_number(record: &mut NodeChange, field: Field, value: f64) {
    match field {
        Field::Opacity => record.set_opacity(Some(value)),
        Field::Width | Field::Height => {
            let mut size = record.size().cloned().unwrap_or(model::Vector {
                x: UNSIZED_LAYER_SIDE,
                y: UNSIZED_LAYER_SIDE,
            });
            if field == Field::Width {
                size.x = value;
            } else {
                size.y = value;
            }
            record.set_size(Some(size));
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
        // A rotation and a size limit have no one field a number sets, and a record holds a
        // weight only in its font's style name, which a number cannot give.
        _ => {}
    }
}

/// Writes the values a layer's bindings give it into its record: the fields, paint colors, and
/// effect properties the scene graph would show. A bound font weight, rotation, or size limit is
/// left to the consumer, since no record field takes it as a number.
pub fn apply<'a>(
    record: &mut NodeChange,
    values: impl IntoIterator<Item = (Target, Cow<'a, BoundValue>)>,
) {
    for (target, value) in values {
        match (target, &*value) {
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
            (
                Target::Field(field @ (Field::FontFamily | Field::FontStyle)),
                BoundValue::Text(name),
            ) => {
                let Some(mut font) = record.font_name().cloned() else {
                    continue;
                };
                let slot = if field == Field::FontFamily {
                    &mut font.family
                } else {
                    &mut font.style
                };
                if slot != name {
                    slot.clone_from(name);
                    font.postscript.clear();
                    record.set_font_name(Some(font));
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
                if let Some(paint) = list.of_mut(record).and_then(|paints| paints.get_mut(index)) {
                    paint.color = Some((*color).into());
                    paint.opacity = Some(*opacity);
                }
            }
            (Target::Effect { index, property }, value) => {
                let Some(effect) = modeled_effect(record, index) else {
                    continue;
                };
                match (property, value) {
                    (EffectProperty::Color, BoundValue::Color(color)) => {
                        effect.color = Some((*color).into());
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
    use crate::bindings::PaintList;
    use crate::variables::Color;

    #[test]
    fn sizes_an_unsized_record_from_the_side_the_reader_counts_it_as() {
        let mut record = NodeChange::default();
        apply(
            &mut record,
            [(
                Target::Field(Field::Height),
                Cow::Owned(BoundValue::Number(20.0)),
            )],
        );
        assert_eq!(
            record.size().map(|size| (size.x, size.y)),
            Some((UNSIZED_LAYER_SIDE, 20.0))
        );
    }

    #[test]
    fn writes_fields_paints_and_text_into_the_record() {
        let mut record = NodeChange::default();
        record.set_size(Some(model::Vector { x: 10.0, y: 10.0 }));
        record.set_fill_paints(Some(vec![model::Paint::default()]));
        record.set_text_data(Some(model::TextData {
            characters: Some("old".to_owned()),
            ..Default::default()
        }));
        let values = [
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
        ];
        apply(
            &mut record,
            values
                .iter()
                .map(|(target, value)| (*target, Cow::Borrowed(value))),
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
