//! Text lengths and decorations (`packages/fig/src/node-change/text/values.ts`).

use open_pencil_fig::model::{Number, NumberUnits, TextDecoration};
use serde::Serialize;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "SCREAMING_SNAKE_CASE")]
pub enum LengthUnit {
    Pixels,
    Percent,
}

/// A line height, letter spacing, or decoration length, in pixels or a percent of the font size.
#[derive(Debug, Clone, Copy, PartialEq, Serialize)]
pub struct Length {
    pub value: f64,
    pub unit: LengthUnit,
}

impl Length {
    pub(in crate::convert) const fn pixels(value: f64) -> Self {
        Self {
            value,
            unit: LengthUnit::Pixels,
        }
    }

    pub(super) const fn percent(value: f64) -> Self {
        Self {
            value,
            unit: LengthUnit::Percent,
        }
    }
}

pub(super) fn decoration(decoration: Option<&TextDecoration>) -> TextDecoration {
    decoration
        .filter(|decoration| !matches!(decoration, TextDecoration::Unlisted(_)))
        .cloned()
        .unwrap_or(TextDecoration::None)
}

/// A decoration thickness or underline offset, or `None` for Auto, which Figma writes as a raw
/// number.
pub(super) fn decoration_length(length: &Number) -> Option<Length> {
    match length.units {
        NumberUnits::Pixels => Some(Length::pixels(length.value)),
        NumberUnits::Percent => Some(Length::percent(length.value)),
        NumberUnits::Raw | NumberUnits::Unlisted(_) => None,
    }
}

/// `None` for auto, which Figma writes as 100 percent; a percent the user set is a raw multiplier.
#[expect(
    clippy::float_cmp,
    reason = "auto is exactly the 100 Figma writes for it"
)]
pub(super) fn line_height(height: &Number) -> Option<Length> {
    match height.units {
        NumberUnits::Percent if height.value == 100.0 => None,
        NumberUnits::Percent => Some(Length::percent(height.value)),
        NumberUnits::Pixels => Some(Length::pixels(height.value)),
        NumberUnits::Raw => Some(Length::percent(height.value * 100.0)),
        NumberUnits::Unlisted(_) => None,
    }
}

pub(super) fn letter_spacing(spacing: &Number) -> Length {
    match spacing.units {
        NumberUnits::Pixels => Length::pixels(spacing.value),
        _ => Length::percent(spacing.value),
    }
}
