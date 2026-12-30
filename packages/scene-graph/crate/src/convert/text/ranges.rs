//! The styles a text gives ranges of its characters (`importStyleRuns` in
//! `packages/fig/src/node-change/style/runs.ts`).

use std::collections::HashMap;

use open_pencil_fig::model::{
    Hyperlink, NodeChange, StyleId, TextCase, TextDecoration, TextDecorationStyle, VariableField,
};
use serde::Serialize;
use serde_with::skip_serializing_none;

use super::font::{Face, FontFeature, FontVariation, features, variations};
use super::values::{Length, decoration, decoration_length, letter_spacing, line_height};
use crate::bindings::{Field, consumption_entries, named_variable};
use crate::convert::paint::{Fill, fills};
use crate::convert::plugin_data;
use crate::records::{Entries, id_of, set_id, style_id};
use crate::variables::Id;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "SCREAMING_SNAKE_CASE")]
pub enum HyperlinkKind {
    Url,
    Node,
}

/// What a link opens: a URL, or a layer by its id.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct HyperlinkTarget {
    pub r#type: HyperlinkKind,
    pub value: String,
}

/// A range's own style over the text's. A field that is set to `None` inside `Some` is the range's
/// own choice of nothing, such as an automatic line height.
#[skip_serializing_none]
#[derive(Debug, Clone, Default, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct TextStyle {
    pub font_family: Option<String>,
    pub font_weight: Option<f64>,
    pub italic: Option<bool>,
    pub font_style: Option<Option<String>>,
    pub font_size: Option<f64>,
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub font_variations: Vec<FontVariation>,
    pub optical_size_from_font_size: Option<bool>,
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub font_features: Vec<FontFeature>,
    pub letter_spacing: Option<Length>,
    pub line_height: Option<Option<Length>>,
    pub text_decoration: Option<TextDecoration>,
    pub text_decoration_style: Option<TextDecorationStyle>,
    pub text_decoration_thickness: Option<Option<Length>>,
    pub text_decoration_skip_ink: Option<bool>,
    pub text_underline_offset: Option<Option<Length>>,
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub text_decoration_fills: Vec<Fill>,
    pub fills: Option<Vec<Fill>>,
    pub text_case: Option<TextCase>,
    pub hyperlink: Option<HyperlinkTarget>,
    pub text_style_id: Option<Option<Id>>,
    pub fill_style_id: Option<Option<Id>>,
    pub bound_variables: Option<Entries>,
}

/// A style over `length` UTF-16 units from `start`.
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct StyleRun {
    pub start: usize,
    pub length: usize,
    pub style: TextStyle,
}

fn hyperlink(link: &Hyperlink) -> Option<HyperlinkTarget> {
    if let Some(url) = link.url.as_ref().filter(|url| !url.is_empty()) {
        return Some(HyperlinkTarget {
            r#type: HyperlinkKind::Url,
            value: url.clone(),
        });
    }
    Some(HyperlinkTarget {
        r#type: HyperlinkKind::Node,
        value: set_id(link.guid.as_ref())?,
    })
}

/// The style a range names, where it is not the one the text uses itself.
fn own_style(range: Option<&StyleId>, text: Option<&StyleId>) -> Option<Option<Id>> {
    let id = style_id(Some(range?));
    (id != style_id(text)).then_some(id)
}

/// The bindings OpenPencil keeps on the text's own record because Figma has no field for them, by
/// the id of the style each range has.
type KeptBindings = serde_json::Map<String, serde_json::Value>;

fn kept_bindings(text: &NodeChange) -> KeptBindings {
    plugin_data::json(text, "textRunBindings").unwrap_or_default()
}

fn bound_field(field: &VariableField) -> Option<&'static str> {
    Some(match field {
        VariableField::FontFamily => "fontFamily",
        VariableField::FontStyle => "fontStyle",
        VariableField::FontSize => "fontSize",
        VariableField::LetterSpacing => "letterSpacing",
        VariableField::LineHeight => "lineHeight",
        VariableField::ParagraphSpacing => "paragraphSpacing",
        VariableField::ParagraphIndent => "paragraphIndent",
        _ => return None,
    })
}

fn bound_variables(range: &NodeChange, kept: &KeptBindings) -> Option<Entries> {
    let kept = range
        .style_id()
        .and_then(|id| kept.get(&id.to_string()))
        .and_then(|bound| plugin_data::texts(bound.clone()))
        .unwrap_or_default();
    let text = consumption_entries(range).into_iter().filter_map(|entry| {
        let field = bound_field(entry.variable_field.as_ref()?)?;
        Some((
            field.to_owned(),
            named_variable(entry.variable_data.as_deref()?)?,
        ))
    });
    let paints = range
        .fill_paints()
        .into_iter()
        .flatten()
        .enumerate()
        .filter_map(|(index, paint)| {
            let alias = paint.color_var.as_ref()?.value.as_ref()?.alias.as_ref()?;
            Some((format!("fills/{index}/color"), id_of(alias.guid.as_ref()?)))
        });
    let bound: Entries = kept.into_iter().chain(text).chain(paints).collect();
    (!bound.is_empty()).then_some(bound)
}

impl TextStyle {
    /// Shows the family or style a bound variable names on the range, as `Text::show_font` does.
    pub(in crate::convert) fn show_font(&mut self, field: Field, name: &str) -> bool {
        match field {
            Field::FontFamily if self.font_family.as_deref() != Some(name) => {
                self.font_family = Some(name.to_owned());
                self.optical_size_from_font_size = Some(true);
            }
            Field::FontStyle
                if self.font_style.as_ref().and_then(Option::as_deref) != Some(name) =>
            {
                let face = Face::named(name);
                self.font_style = Some(Some(name.to_owned()));
                self.font_weight = Some(face.weight);
                self.italic = Some(face.italic);
            }
            _ => return false,
        }
        true
    }

    fn of(range: &NodeChange, text: &NodeChange, kept: &KeptBindings) -> Self {
        let name = range.font_name();
        let face = name.map(|name| Face::saved(text, name));
        Self {
            font_family: name.map(|name| name.family.clone()),
            font_weight: face.map(|face| face.weight),
            italic: face.map(|face| face.italic),
            font_style: name.map(|name| Some(name.style.clone()).filter(|style| !style.is_empty())),
            font_size: range.font_size(),
            font_variations: variations(range),
            // Figma detaches a range's optical size from its font size in the range's own style.
            optical_size_from_font_size: range
                .detach_optical_size_from_font_size()
                .map(|detached| !detached),
            font_features: features(range),
            letter_spacing: range.letter_spacing().map(letter_spacing),
            line_height: range.line_height().map(line_height),
            text_decoration: range.text_decoration().map(|name| decoration(Some(name))),
            text_decoration_style: range.text_decoration_style().cloned(),
            text_decoration_thickness: range.text_decoration_thickness().map(decoration_length),
            text_decoration_skip_ink: range.text_decoration_skip_ink(),
            text_underline_offset: range.text_underline_offset().map(decoration_length),
            text_decoration_fills: fills(range.text_decoration_fill_paints()),
            // An empty list is the range's own: Figma draws it as nothing.
            fills: range.fill_paints().map(|paints| fills(Some(paints))),
            text_case: range
                .text_case()
                .filter(|case| !matches!(case, TextCase::Unlisted(_)))
                .cloned(),
            hyperlink: range.hyperlink().and_then(hyperlink),
            text_style_id: own_style(range.style_id_for_text(), text.style_id_for_text()),
            fill_style_id: own_style(range.style_id_for_fill(), text.style_id_for_fill()),
            bound_variables: bound_variables(range, kept),
        }
    }
}

/// The style of each UTF-16 unit, which runs count. Figma saves one for each code point; a file
/// with more was saved with one for each unit (`styleIDsByUnit`).
fn style_ids_by_unit(characters: &str, ids: &[u32]) -> Vec<u32> {
    if ids.len() > characters.chars().count() {
        return ids.to_vec();
    }
    characters
        .chars()
        .zip(ids)
        .flat_map(|(point, id)| std::iter::repeat_n(*id, point.len_utf16()))
        .collect()
}

/// The runs of characters that share a style of their own.
pub(super) fn style_runs(record: &NodeChange) -> Vec<StyleRun> {
    let Some(text) = record.text_data() else {
        return Vec::new();
    };
    let kept = kept_bindings(record);
    let mut styles: HashMap<u32, TextStyle> = HashMap::new();
    for range in text.style_override_table.iter().flatten() {
        // Characters with style 0 have the text's own.
        let Some(id) = range.style_id().filter(|id| *id != 0) else {
            continue;
        };
        let style = TextStyle::of(range, record, &kept);
        if style != TextStyle::default() {
            styles.insert(id, style);
        }
    }
    let characters = text.characters.as_deref().unwrap_or_default();
    let mut ids = style_ids_by_unit(
        characters,
        text.character_style_ids.as_deref().unwrap_or_default(),
    );
    // The scene graph keeps links on ranges only, so a link the text keeps for itself goes on
    // every character apart from those that name their own.
    if let Some(link) = record.hyperlink().and_then(hyperlink) {
        ids.resize(characters.encode_utf16().count(), 0);
        for style in styles.values_mut() {
            style.hyperlink.get_or_insert_with(|| link.clone());
        }
        styles.insert(
            0,
            TextStyle {
                hyperlink: Some(link),
                ..TextStyle::default()
            },
        );
    }
    if styles.is_empty() {
        return Vec::new();
    }
    let mut start = 0;
    ids.chunk_by(|a, b| a == b)
        .filter_map(|run| {
            let at = start;
            start += run.len();
            Some(StyleRun {
                start: at,
                length: run.len(),
                style: styles.get(run.first()?)?.clone(),
            })
        })
        .collect()
}
