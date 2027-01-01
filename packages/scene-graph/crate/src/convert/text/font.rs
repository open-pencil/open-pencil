//! A text's face, OpenType features, and variable font axes
//! (`packages/fig/src/node-change/font/`).

use open_pencil_fig::model::{
    FontName, FontStyle, FontVariantCaps, FontVariantNumericFigure, FontVariantNumericFraction,
    FontVariantNumericSpacing, FontVariantPosition, NodeChange, OpenTypeFeature,
};
use serde::Serialize;

use crate::records::kiwi_name;

const REGULAR_WEIGHT: f64 = 400.0;

/// The width words a face's name can hold beside its weight.
const WIDTH_NAMES: [&str; 19] = [
    "ultracondensed",
    "ultracompressed",
    "extracompressed",
    "extracondensed",
    "compressed",
    "condensed",
    "narrow",
    "semicompressed",
    "semicondensed",
    "demicondensed",
    "semiexpanded",
    "semiextended",
    "expanded",
    "extended",
    "wide",
    "extraexpanded",
    "extraextended",
    "ultraexpanded",
    "ultraextended",
];

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct FontFeature {
    pub tag: String,
    pub enabled: bool,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct FontVariation {
    pub axis: String,
    pub value: f64,
}

#[derive(Debug, Clone, Copy, PartialEq)]
pub(super) struct Face {
    pub(super) weight: f64,
    pub(super) italic: bool,
}

impl Face {
    pub(super) const REGULAR: Self = Self {
        weight: REGULAR_WEIGHT,
        italic: false,
    };

    /// The weight and slant of the face `name` names in `text`, as Figma saved them beside its
    /// glyphs, or as the name's own words tell them where the file saved no glyphs.
    pub(super) fn saved(text: &NodeChange, name: &FontName) -> Self {
        let saved = text
            .derived_text_data()
            .and_then(|derived| derived.font_meta_data.as_ref())
            .and_then(|fonts| {
                fonts.iter().find(|font| {
                    font.key
                        .as_ref()
                        .is_some_and(|key| key.family == name.family && key.style == name.style)
                })
            });
        if let Some(font) = saved
            && let Some(weight) = font.font_weight
        {
            return Self {
                weight: f64::from(weight),
                italic: font.font_style == Some(FontStyle::Italic),
            };
        }
        Self::named(&name.style)
    }

    /// The weight and slant a face's name tells, as `SemiBold Italic`.
    pub(super) fn named(style: &str) -> Self {
        let lower = style.to_lowercase();
        let slant = [lower.find("italic"), lower.find("oblique")]
            .into_iter()
            .flatten()
            .min();
        let upright = match slant {
            // Both words end before the next one could start inside them.
            Some(at) if lower[at..].starts_with("italic") => {
                format!("{}{}", &lower[..at], &lower[at + "italic".len()..])
            }
            Some(at) => format!("{}{}", &lower[..at], &lower[at + "oblique".len()..]),
            None => lower,
        };
        let name: String = upright
            .chars()
            .filter(char::is_ascii_alphanumeric)
            .collect();
        Self {
            weight: weight_named(&without_width(&name)),
            italic: slant.is_some(),
        }
    }
}

/// `name` without the first width word in it, the longest that starts there.
fn without_width(name: &str) -> String {
    for at in 0..name.len() {
        let width = WIDTH_NAMES
            .iter()
            .filter(|width| name[at..].starts_with(**width))
            .map(|width| width.len())
            .max();
        if let Some(length) = width {
            return format!("{}{}", &name[..at], &name[at + length..]);
        }
    }
    name.to_owned()
}

/// The weight a face's name tells: a number from 100 to 900 in it, or the word it is.
fn weight_named(name: &str) -> f64 {
    let number = name
        .split(|character: char| !character.is_ascii_digit())
        .find(|digits| matches!(digits.as_bytes(), [first, b'0', b'0'] if *first != b'0'))
        .and_then(|digits| digits.parse().ok());
    if let Some(weight) = number {
        return weight;
    }
    match name {
        "thin" | "hairline" | "extrathin" | "ultrathin" => 100.0,
        "extralight" | "ultralight" => 200.0,
        "light" => 300.0,
        "medium" => 500.0,
        "semibold" | "demibold" => 600.0,
        "bold" => 700.0,
        "extrabold" | "ultrabold" => 800.0,
        "black" | "heavy" => 900.0,
        _ => REGULAR_WEIGHT,
    }
}

/// The axes a record sets, each by its four-letter tag.
pub(super) fn variations(record: &NodeChange) -> Vec<FontVariation> {
    record
        .font_variations()
        .into_iter()
        .flatten()
        .filter_map(|variation| {
            let axis = match variation.axis_tag {
                Some(tag) => tag.to_be_bytes().map(char::from).iter().collect(),
                None => variation.axis_name.clone().unwrap_or_default(),
            };
            Some(FontVariation {
                axis,
                value: variation.value?,
            })
        })
        .filter(|variation| !variation.axis.is_empty())
        .collect()
}

/// The features a record turns on or off, each once, by the field that first names it.
pub(super) fn features(record: &NodeChange) -> Vec<FontFeature> {
    let mut features: Vec<FontFeature> = Vec::new();
    let mut add = |tag: &str, enabled: bool| {
        if !features.iter().any(|feature| feature.tag == tag) {
            features.push(FontFeature {
                tag: tag.to_owned(),
                enabled,
            });
        }
    };
    for (enabled, tag) in [
        (record.font_variant_common_ligatures(), "LIGA"),
        (record.font_variant_contextual_ligatures(), "CALT"),
        (record.font_variant_discretionary_ligatures(), "DLIG"),
        (record.font_variant_historical_ligatures(), "HLIG"),
        (record.font_variant_ordinal(), "ORDN"),
        (record.font_variant_slashed_zero(), "ZERO"),
    ] {
        if let Some(enabled) = enabled {
            add(tag, enabled);
        }
    }
    let figure = match record.font_variant_numeric_figure() {
        Some(FontVariantNumericFigure::Lining) => Some("LNUM"),
        Some(FontVariantNumericFigure::Oldstyle) => Some("ONUM"),
        _ => None,
    };
    let spacing = match record.font_variant_numeric_spacing() {
        Some(FontVariantNumericSpacing::Proportional) => Some("PNUM"),
        Some(FontVariantNumericSpacing::Tabular) => Some("TNUM"),
        _ => None,
    };
    let fraction = match record.font_variant_numeric_fraction() {
        Some(FontVariantNumericFraction::Diagonal) => Some("FRAC"),
        Some(FontVariantNumericFraction::Stacked) => Some("AFRC"),
        _ => None,
    };
    let caps: &[&str] = match record.font_variant_caps() {
        Some(FontVariantCaps::Small) => &["SMCP"],
        Some(FontVariantCaps::Petite) => &["PCAP"],
        Some(FontVariantCaps::AllSmall) => &["SMCP", "C2SC"],
        Some(FontVariantCaps::AllPetite) => &["PCAP", "C2PC"],
        Some(FontVariantCaps::Unicase) => &["UNIC"],
        Some(FontVariantCaps::Titling) => &["TITL"],
        _ => &[],
    };
    let position = match record.font_variant_position() {
        Some(FontVariantPosition::Sub) => Some("SUBS"),
        Some(FontVariantPosition::Super) => Some("SUPS"),
        _ => None,
    };
    let numeric = [figure, spacing, fraction].into_iter().flatten();
    for tag in numeric.chain(caps.iter().copied()).chain(position) {
        add(tag, true);
    }
    let mut toggle = |tags: Option<&Vec<OpenTypeFeature>>, enabled| {
        for tag in tags.into_iter().flatten() {
            add(&kiwi_name(tag).to_uppercase(), enabled);
        }
    };
    toggle(record.toggled_on_ot_features(), true);
    toggle(record.toggled_off_ot_features(), false);
    features
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn tells_a_faces_weight_and_slant_from_its_name() {
        for (style, weight, italic) in [
            ("Semi Bold Italic", 600.0, true),
            ("Condensed ExtraBold", 800.0, false),
            ("Bold Oblique", 700.0, true),
            ("W500", 500.0, false),
            ("Italic", 400.0, true),
            ("Ultra Condensed Light", 300.0, false),
            ("Größe", 400.0, false),
            ("", 400.0, false),
        ] {
            assert_eq!(Face::named(style), Face { weight, italic }, "{style}");
        }
    }
}
