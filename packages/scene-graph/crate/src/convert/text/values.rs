//! Text lengths and decorations (`packages/fig/src/node-change/text/values.ts`).

use open_pencil_fig::model::{Number, NumberUnits, TextDecoration};
use serde::Serialize;

/// A line height or letter spacing, in pixels or a percent of the font size.
#[derive(Debug, Clone, Copy, PartialEq, Serialize)]
pub struct Length {
    pub value: f64,
    pub unit: &'static str,
}

impl Length {
    pub(super) const fn pixels(value: f64) -> Self {
        Self {
            value,
            unit: "PIXELS",
        }
    }

    pub(super) const fn percent(value: f64) -> Self {
        Self {
            value,
            unit: "PERCENT",
        }
    }
}

pub(super) fn decoration(decoration: Option<&TextDecoration>) -> &'static str {
    match decoration {
        Some(TextDecoration::Underline) => "UNDERLINE",
        Some(TextDecoration::Strikethrough) => "STRIKETHROUGH",
        _ => "NONE",
    }
}

/// A decoration thickness or underline offset; Figma writes one set back to Auto as a raw number.
pub(super) fn decoration_length(length: Option<&Number>) -> Option<f64> {
    length
        .filter(|length| length.units != NumberUnits::Raw)
        .map(|length| length.value)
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
