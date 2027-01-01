//! A record's text: its characters, face, spacing, ranges, paragraphs, and the glyphs Figma saved
//! (`convertTextProps` in `packages/fig/src/node-change/convert.ts`).

mod font;
mod glyphs;
mod paragraphs;
mod ranges;
mod values;

pub use font::{FontFeature, FontVariation};
pub use glyphs::Glyph;
pub use paragraphs::{ListType, Paragraph};
pub use ranges::{HyperlinkKind, HyperlinkTarget, StyleRun, TextStyle};
pub use values::{Length, LengthUnit};

use std::collections::HashSet;

use open_pencil_fig::Blobs;
use open_pencil_fig::model::{
    LeadingTrim, NodeChange, NumberUnits, TextAlignHorizontal, TextAlignVertical, TextAutoResize,
    TextCase, TextDecoration, TextDecorationStyle, TextTruncation,
};
use serde::Serialize;

use super::paint::{Fill, fills};
use super::plugin_data::{self, Direction};
use crate::bindings::Field;
use crate::records::{finite, finite_or_zero};

const DEFAULT_FONT_FAMILY: &str = "Inter";
const DEFAULT_FONT_SIZE: f64 = 14.0;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "SCREAMING_SNAKE_CASE")]
pub enum Truncation {
    Disabled,
    Ending,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Text {
    pub text: String,
    pub font_size: f64,
    pub font_family: String,
    pub font_weight: f64,
    pub italic: bool,
    /// The face's exact name, which its weight and slant cannot always tell.
    pub font_style: Option<String>,
    pub text_align_horizontal: TextAlignHorizontal,
    pub text_align_vertical: TextAlignVertical,
    pub text_auto_resize: TextAutoResize,
    pub text_case: TextCase,
    pub text_decoration: TextDecoration,
    pub text_decoration_style: TextDecorationStyle,
    pub text_decoration_thickness: Option<Length>,
    pub text_decoration_fills: Vec<Fill>,
    pub text_decoration_skip_ink: bool,
    pub text_underline_offset: Option<Length>,
    pub leading_trim: LeadingTrim,
    /// `None` lines up each line at its own font's height.
    pub line_height: Option<Length>,
    pub letter_spacing: Length,
    pub max_lines: Option<i32>,
    pub text_paragraphs: Vec<Paragraph>,
    pub list_spacing: f64,
    pub paragraph_spacing: f64,
    pub paragraph_indent: f64,
    pub hanging_list: bool,
    pub style_runs: Vec<StyleRun>,
    pub font_variations: Vec<FontVariation>,
    pub optical_size_from_font_size: bool,
    pub font_features: Vec<FontFeature>,
    pub text_truncation: Truncation,
    pub text_direction: Direction,
    pub derived_text_height: Option<f64>,
    pub derived_text_glyphs: Vec<Glyph>,
}

/// A text's line height. Figma saves each line at the larger of its line height and its tallest
/// font's height, so a first line shorter than the text's height in pixels was laid out at
/// another one, which a style the text uses set; unless the line has a range with its own.
fn line_height(record: &NodeChange) -> Option<Length> {
    let saved = record.line_height()?;
    let first = record
        .derived_text_data()
        .and_then(|derived| derived.baselines.as_ref()?.first());
    if saved.units == NumberUnits::Pixels
        && let Some(first) = first
        && let Some(height) = finite(first.line_height)
        && height < saved.value
        && !range_sets_line_height(record, first.first_character, first.end_character)
    {
        return Some(Length::pixels(height));
    }
    values::line_height(saved)
}

/// Whether a character from `start` up to `end` has a line height from its range's style.
fn range_sets_line_height(record: &NodeChange, start: Option<u32>, end: Option<u32>) -> bool {
    let Some(text) = record.text_data() else {
        return false;
    };
    let ids = text.character_style_ids.as_deref().unwrap_or_default();
    let start = (start.unwrap_or(0) as usize).min(ids.len());
    let end = end.map_or(ids.len(), |end| (end as usize).min(ids.len()));
    let setting: HashSet<u32> = text
        .style_override_table
        .iter()
        .flatten()
        .filter(|style| style.line_height().is_some())
        .filter_map(NodeChange::style_id)
        .filter(|id| *id != 0)
        .collect();
    let mut shown = ids.get(start..end).unwrap_or_default().iter();
    shown.any(|id| setting.contains(id))
}

/// How tall the lines Figma saved are, from the top of the first to the bottom of the last: a
/// fixed-size text's box stays the same even when its lines draw past it. `None` for a text whose
/// box grows to its lines.
fn saved_lines_height(record: &NodeChange) -> Option<f64> {
    if matches!(
        record.text_auto_resize(),
        Some(TextAutoResize::Height | TextAutoResize::WidthAndHeight)
    ) {
        return None;
    }
    let lines = record.derived_text_data()?.baselines.as_ref()?;
    let (mut top, mut bottom) = (f64::INFINITY, f64::NEG_INFINITY);
    for line in lines {
        let y = line
            .line_y
            .or_else(|| Some(line.position.as_ref()?.y - line.line_ascent?))?;
        top = top.min(y);
        bottom = bottom.max(y + line.line_height?);
    }
    (!lines.is_empty()).then_some(bottom - top)
}

impl Text {
    /// Shows the family or style a bound variable names, and says whether that changes the face
    /// (`boundFace`). Another family has other optical sizes, so a size set for the old one no
    /// longer applies.
    pub(super) fn show_font(&mut self, field: Field, name: &str) -> bool {
        match field {
            Field::FontFamily if self.font_family != name => {
                name.clone_into(&mut self.font_family);
                self.optical_size_from_font_size = true;
            }
            Field::FontStyle if self.font_style.as_deref() != Some(name) => {
                let face = font::Face::named(name);
                self.font_style = Some(name.to_owned());
                self.font_weight = face.weight;
                self.italic = face.italic;
            }
            _ => return false,
        }
        true
    }

    pub(super) fn of(record: &NodeChange, blobs: &Blobs<'_>) -> Self {
        let characters = record
            .text_data()
            .and_then(|text| text.characters.as_deref())
            .unwrap_or_default();
        let name = record.font_name();
        let face = name.map_or(font::Face::REGULAR, |name| font::Face::saved(record, name));
        let text_data = record.text_data();
        Self {
            text: characters.to_owned(),
            font_size: finite(record.font_size()).unwrap_or(DEFAULT_FONT_SIZE),
            font_family: name.map_or_else(
                || DEFAULT_FONT_FAMILY.to_owned(),
                |name| name.family.clone(),
            ),
            font_weight: face.weight,
            italic: face.italic,
            font_style: name
                .map(|name| name.style.clone())
                .filter(|style| !style.is_empty()),
            text_align_horizontal: record
                .text_align_horizontal()
                .cloned()
                .unwrap_or(TextAlignHorizontal::Left),
            text_align_vertical: record
                .text_align_vertical()
                .cloned()
                .unwrap_or(TextAlignVertical::Top),
            text_auto_resize: record
                .text_auto_resize()
                .cloned()
                .unwrap_or(TextAutoResize::None),
            text_case: record.text_case().cloned().unwrap_or(TextCase::Original),
            text_decoration: values::decoration(record.text_decoration()),
            text_decoration_style: record
                .text_decoration_style()
                .cloned()
                .unwrap_or(TextDecorationStyle::Solid),
            text_decoration_thickness: record
                .text_decoration_thickness()
                .and_then(values::decoration_length),
            text_decoration_fills: fills(record.text_decoration_fill_paints()),
            text_decoration_skip_ink: record.text_decoration_skip_ink().unwrap_or(true),
            text_underline_offset: record
                .text_underline_offset()
                .and_then(values::decoration_length),
            leading_trim: record.leading_trim().cloned().unwrap_or(LeadingTrim::None),
            line_height: line_height(record),
            letter_spacing: record
                .letter_spacing()
                .map_or(Length::percent(0.0), values::letter_spacing),
            max_lines: record.max_lines(),
            text_paragraphs: text_data
                .map(|text| {
                    paragraphs::paragraphs(
                        text.lines.as_deref().unwrap_or_default(),
                        text.style_override_table.as_ref(),
                    )
                })
                .unwrap_or_default(),
            list_spacing: finite_or_zero(record.list_spacing()),
            paragraph_spacing: finite_or_zero(record.paragraph_spacing()),
            paragraph_indent: finite_or_zero(record.paragraph_indent()),
            hanging_list: record.hanging_list().unwrap_or(false),
            style_runs: ranges::style_runs(record),
            font_variations: font::variations(record),
            optical_size_from_font_size: record.detach_optical_size_from_font_size() != Some(true),
            font_features: font::features(record),
            text_truncation: match record.text_truncation() {
                Some(TextTruncation::Ending) => Truncation::Ending,
                _ => Truncation::Disabled,
            },
            text_direction: plugin_data::direction(record, "textDirection"),
            derived_text_height: saved_lines_height(record),
            derived_text_glyphs: record
                .derived_text_data()
                .and_then(|derived| glyphs::glyphs(derived, blobs, characters))
                .unwrap_or_default(),
        }
    }
}
