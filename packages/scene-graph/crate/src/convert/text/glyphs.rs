//! The glyphs Figma saved for a text (`convertFigmaDerivedTextGlyphs`).

use open_pencil_fig::model::{DerivedTextData, EmojiImageSet};
use serde::Serialize;

use crate::convert::blobs::Blobs;

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Glyph {
    /// The document blob the glyph's outline is in.
    pub commands_blob: u32,
    pub x: f64,
    pub y: f64,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub font_size: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub first_character: Option<u32>,
    /// In radians.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub rotation: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub advance: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub emoji_code_points: Option<Vec<u32>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub emoji_image_set: Option<&'static str>,
}

/// OpenPencil wrote text it had no glyphs for as one unwrapped line, with a character offset map
/// one entry longer than the text. Figma's map has one entry per character, so that length with
/// every glyph on the one baseline tells glyphs that were never laid out at the text's width.
fn is_unshaped(derived: &DerivedTextData, characters: &str) -> bool {
    let offsets = derived
        .logical_index_to_character_offset_map
        .as_ref()
        .map(Vec::len);
    if offsets != Some(characters.encode_utf16().count() + 1) {
        return false;
    }
    let Some([baseline]) = derived.baselines.as_deref() else {
        return false;
    };
    let line = baseline.position.as_ref().map(|position| position.y);
    derived.glyphs.iter().flatten().all(|glyph| {
        glyph.rotation.unwrap_or(0.0) == 0.0
            && glyph.position.as_ref().map(|position| position.y) == line
    })
}

/// The glyphs to draw, or `None` where the file saved none that can be: layout with some outlines
/// missing would draw the text with gaps.
pub(super) fn glyphs(
    derived: &DerivedTextData,
    blobs: &Blobs<'_>,
    characters: &str,
) -> Option<Vec<Glyph>> {
    let saved = derived.glyphs.as_deref()?;
    if is_unshaped(derived, characters) {
        return None;
    }
    // Truncated text is laid out whole, with an ellipsis glyph where it is cut; Figma hides the
    // glyphs from there on.
    let shown = derived
        .truncation_start_index
        .and_then(|start| usize::try_from(start).ok())
        .map_or(saved.len(), |start| start.min(saved.len()));
    saved
        .iter()
        .take(shown)
        .map(|glyph| {
            let commands_blob = glyph.commands_blob?;
            blobs.get(commands_blob)?;
            let position = glyph.position.as_ref()?;
            let emoji = glyph
                .emoji_code_points
                .clone()
                .filter(|points| !points.is_empty());
            Some(Glyph {
                commands_blob,
                x: position.x,
                y: position.y,
                font_size: glyph.font_size,
                first_character: glyph.first_character,
                rotation: glyph.rotation,
                // Kiwi stores the advance in ems.
                advance: glyph
                    .advance
                    .zip(glyph.font_size)
                    .map(|(advance, size)| advance * size)
                    .filter(|advance| advance.is_finite()),
                emoji_image_set: (emoji.is_some()
                    && glyph.emoji_image_set == Some(EmojiImageSet::Noto))
                .then_some("NOTO"),
                emoji_code_points: emoji,
            })
        })
        .collect()
}
