//! A layer's bound values shown on it, with what else each one changes, as the reader's document
//! binding passes write them (`packages/fig/src/document/bindings/`).

use open_pencil_fig::Expansion;
use open_pencil_fig::expand::OccurrenceId;
use typed_index_collections::TiSlice;

use super::text::Length;
use super::{Kind, Layer, TextStyle};
use crate::bindings::{
    BoundSize, BoundValue, EffectProperty, Field, LayerValues, PaintList, Target,
};
use crate::resize::Page;

/// Gives `slot` a value, and says whether that changes it.
fn put<T: PartialEq>(slot: &mut T, value: T) -> bool {
    let changes = *slot != value;
    *slot = value;
    changes
}

/// A bound number, or the number of pixels a bound length is.
fn number(value: &BoundValue) -> Option<f64> {
    match value {
        BoundValue::Number(value) | BoundValue::Length { value, .. } => Some(*value),
        _ => None,
    }
}

/// The font names among a text style's values.
fn fonts(values: &[(Field, BoundValue)]) -> impl Iterator<Item = (Field, &str)> {
    values.iter().filter_map(|(field, value)| match value {
        BoundValue::Text(name) if field.is_font() => Some((*field, name.as_str())),
        _ => None,
    })
}

impl TextStyle {
    /// Shows what the range's style binds, and says whether that changes the range.
    fn bind(&mut self, values: &[(Field, BoundValue)]) -> bool {
        let mut changed = false;
        for (field, value) in values {
            let Some(value) = number(value) else {
                continue;
            };
            changed |= match field {
                Field::FontSize => put(&mut self.font_size, Some(value)),
                Field::FontWeight => put(&mut self.font_weight, Some(value)),
                Field::LetterSpacing => put(&mut self.letter_spacing, Some(Length::pixels(value))),
                Field::LineHeight => put(&mut self.line_height, Some(Some(Length::pixels(value)))),
                _ => false,
            };
        }
        changed
    }

    /// Shows the fonts the range's style binds, or its own where it uses none the document holds.
    fn bind_fonts(&mut self, bound: &LayerValues) -> bool {
        let style = self.text_style_id.as_ref().and_then(Option::as_ref);
        let mut styles = bound.range_styles.iter();
        let styled = style.and_then(|style| styles.find(|(id, _)| id == style));
        let fonts: Vec<(Field, &str)> = if let Some((_, values)) = styled {
            fonts(values).collect()
        } else {
            let own = |field: Field| {
                let variable = self.bound_variables.as_ref()?.get(field.name())?;
                let mut names = bound.range_fonts.iter();
                let (_, name) = names.find(|(known, _)| known == variable)?;
                Some((field, name.as_str()))
            };
            let fields = [Field::FontFamily, Field::FontStyle];
            fields.into_iter().filter_map(own).collect()
        };
        let shown = fonts
            .into_iter()
            .map(|(field, name)| self.show_font(field, name));
        shown.fold(false, |changed, shows| changed | shows)
    }
}

/// Shows the values `bound_values` found on the layers of the page it found them for.
/// A frame that takes another size moves the layers in it by their constraints.
///
/// # Panics
/// Where either list is not one of every occurrence of `expansion`.
pub fn bind_page(
    expansion: &Expansion<'_>,
    layers: &mut TiSlice<OccurrenceId, Option<Layer>>,
    bound: &TiSlice<OccurrenceId, LayerValues>,
) {
    let occurrences = expansion.occurrences.len();
    assert_eq!((layers.len(), bound.len()), (occurrences, occurrences));
    let mut page = Page {
        expansion,
        layers,
        bound,
    };
    // Occurrences come parents first, so a layer is placed by its parent's size, then takes its
    // own.
    for (at, values) in expansion.occurrences.keys().zip(bound) {
        for &size in &values.sizes {
            page.resize(at, size);
        }
        if let Some(layer) = &mut page.layers[at] {
            layer.bind(values);
        }
    }
}

impl Layer {
    pub(crate) fn bind_size(&mut self, size: BoundSize) {
        for (field, side) in [(Field::Width, size.width), (Field::Height, size.height)] {
            if let Some(side) = side {
                self.bind_own_field(field, &BoundValue::Number(side));
            }
        }
    }

    /// Shows the values the layer's bindings, its text style's, and its ranges' styles' give it,
    /// all but its size.
    fn bind(&mut self, bound: &LayerValues) {
        self.bindings.scale(&bound.scales);
        self.component_scale = Some(bound.scales.layout());
        for (target, value) in &bound.values {
            match (*target, value) {
                (Target::Field(field), value) => self.bind_own_field(field, value),
                (Target::Paint { list, index }, BoundValue::Paint { color, opacity }) => {
                    let paint = match list {
                        PaintList::Fills => self.fills.get_mut(index),
                        PaintList::Strokes => {
                            let strokes = &mut self.strokes.strokes;
                            strokes.get_mut(index).map(|stroke| &mut stroke.paint)
                        }
                    };
                    if let Some(paint) = paint {
                        paint.color = (*color).into();
                        paint.opacity = *opacity;
                    }
                }
                (Target::Effect { index, property }, value) => {
                    self.bind_effect(index, property, value);
                }
                _ => {}
            }
        }
        self.bind_text_styles(bound);
    }

    fn bind_own_field(&mut self, field: Field, value: &BoundValue) {
        let changed = match (field, value) {
            (Field::Visible, BoundValue::Boolean(visible)) => put(&mut self.visible, *visible),
            (Field::Text, BoundValue::Text(text)) => put(&mut self.text.text, text.clone()),
            (_, BoundValue::Text(name)) => self.text.show_font(field, name),
            (_, value) => number(value).is_some_and(|value| self.set_number(field, value)),
        };
        if !changed || self.node_type != Kind::Text {
            return;
        }
        match field {
            // Lettering on a path takes its box's new size with the path.
            Field::Width | Field::Height if self.vector.text_path_data.is_some() => {
                self.derived_layout = None;
            }
            Field::Width
            | Field::Height
            | Field::Text
            | Field::FontSize
            | Field::LineHeight
            | Field::LetterSpacing
            | Field::FontFamily
            | Field::FontStyle => self.forget_text_layout(),
            _ => {}
        }
    }

    /// Drops the layout Figma saved, which was for the text as it was.
    pub(crate) fn forget_text_layout(&mut self) {
        self.derived_layout = None;
        self.text.derived_text_glyphs.clear();
        self.vector.text_path_data = None;
    }

    /// Sets a field to a number, and says whether that changes it.
    fn set_number(&mut self, field: Field, value: f64) -> bool {
        let (shape, layout, placement) = (&mut self.shape, &mut self.layout, &mut self.placement);
        let slot = match field {
            Field::CornerRadius => &mut shape.corner_radius,
            Field::TopLeftRadius => &mut shape.top_left_radius,
            Field::TopRightRadius => &mut shape.top_right_radius,
            Field::BottomLeftRadius => &mut shape.bottom_left_radius,
            Field::BottomRightRadius => &mut shape.bottom_right_radius,
            Field::BorderTopWeight => &mut shape.border_top_weight,
            Field::BorderBottomWeight => &mut shape.border_bottom_weight,
            Field::BorderLeftWeight => &mut shape.border_left_weight,
            Field::BorderRightWeight => &mut shape.border_right_weight,
            Field::ItemSpacing => &mut layout.item_spacing,
            Field::PaddingLeft => &mut layout.padding_left,
            Field::PaddingTop => &mut layout.padding_top,
            Field::PaddingRight => &mut layout.padding_right,
            Field::PaddingBottom => &mut layout.padding_bottom,
            Field::Opacity => &mut self.opacity,
            Field::Width => &mut placement.width,
            Field::Height => &mut placement.height,
            Field::X => &mut placement.x,
            Field::Y => &mut placement.y,
            Field::Rotation => &mut placement.rotation,
            Field::FontSize => &mut self.text.font_size,
            Field::FontWeight => &mut self.text.font_weight,
            Field::StrokeWeight => {
                // The scene graph keeps the layer's stroke settings on each stroke too.
                for stroke in &mut self.strokes.strokes {
                    stroke.weight = value;
                }
                &mut self.strokes.stroke_weight
            }
            Field::MinWidth => return put(&mut shape.min_width, Some(value)),
            Field::MaxWidth => return put(&mut shape.max_width, Some(value)),
            Field::MinHeight => return put(&mut shape.min_height, Some(value)),
            Field::MaxHeight => return put(&mut shape.max_height, Some(value)),
            Field::CounterAxisSpacing => {
                return put(&mut layout.counter_axis_spacing, Some(value));
            }
            Field::GridRowGap => return put(&mut layout.grid_row_gap, Some(value)),
            Field::GridColumnGap => return put(&mut layout.grid_column_gap, Some(value)),
            Field::LetterSpacing => {
                return put(&mut self.text.letter_spacing, Length::pixels(value));
            }
            Field::LineHeight => {
                return put(&mut self.text.line_height, Some(Length::pixels(value)));
            }
            Field::Text | Field::Visible | Field::FontFamily | Field::FontStyle => return false,
        };
        put(slot, value)
    }

    fn bind_effect(&mut self, index: usize, property: EffectProperty, value: &BoundValue) {
        let Some(effect) = self.effects.get_mut(index) else {
            return;
        };
        let slot = match property {
            EffectProperty::Color => {
                if let BoundValue::Color(color) = value {
                    effect.color = (*color).into();
                }
                return;
            }
            EffectProperty::Radius => &mut effect.radius,
            EffectProperty::Spread => &mut effect.spread,
            EffectProperty::OffsetX => &mut effect.offset.x,
            EffectProperty::OffsetY => &mut effect.offset.y,
        };
        if let Some(value) = number(value) {
            *slot = value;
        }
    }

    /// The size of the first character: its range's, or the text's.
    fn first_character_size(&self) -> f64 {
        let runs = &self.text.style_runs;
        let first = runs.iter().find(|run| run.start == 0);
        first
            .and_then(|run| run.style.font_size)
            .unwrap_or(self.text.font_size)
    }

    fn bind_text_styles(&mut self, bound: &LayerValues) {
        let size = self.first_character_size();
        let mut changed = false;
        for (field, value) in &bound.text_style {
            changed |= number(value).is_some_and(|value| self.set_number(*field, value));
        }
        for run in &mut self.text.style_runs {
            let Some(Some(style)) = &run.style.text_style_id else {
                continue;
            };
            let styles = &bound.range_styles;
            if let Some((_, values)) = styles.iter().find(|(id, _)| id == style) {
                changed |= run.style.bind(values);
            }
        }
        // Figma may have saved the style's old size beside glyphs it shaped at the size the
        // variable gives; those glyphs are the text as it now is.
        let resolved = self.first_character_size();
        let glyphs = &self.text.derived_text_glyphs;
        let moved = resolved.to_bits() != size.to_bits();
        let shaped_resolved = moved
            && glyphs
                .first()
                .is_some_and(|glyph| glyph.font_size == Some(resolved));
        let mut other_font = false;
        for (field, name) in fonts(&bound.text_style) {
            other_font |= self.text.show_font(field, name);
        }
        for run in &mut self.text.style_runs {
            other_font |= run.style.bind_fonts(bound);
        }
        if other_font || (changed && !shaped_resolved) {
            self.forget_text_layout();
        }
    }
}
