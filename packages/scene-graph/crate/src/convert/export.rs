//! The exports a layer is set up with (`extractExportSettings` in
//! `packages/fig/src/node-change/plugin-data.ts`).

use open_pencil_fig::model::{
    self, ExportConstraintType, ExportSVGIDMode, ExportSettings, ImageType, NodeChange,
};
use serde::{Deserialize, Serialize};

use super::plugin_data::{self, present};

/// A larger scale would ask for a canvas no memory holds.
const SCALES: (f64, f64) = (0.01, 1024.0);

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "kebab-case")]
pub enum ExportFormat {
    Png,
    Jpg,
    Webp,
    Svg,
    Pdf,
    Lottie,
    Dotlottie,
    Pptx,
    Drawio,
    Md,
    DesignMd,
    Spec,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub enum ExportColorProfile {
    #[serde(rename = "DOCUMENT")]
    Document,
    #[serde(rename = "SRGB")]
    Srgb,
    #[serde(rename = "DISPLAY_P3_V4")]
    DisplayP3,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "UPPERCASE")]
pub enum ExportSide {
    Width,
    Height,
}

/// The length one side is exported at.
#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
pub struct ExportSize {
    pub r#type: ExportSide,
    pub value: f64,
}

/// One export; an option left out is at Figma's default.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ExportSetting {
    pub scale: f64,
    pub format: ExportFormat,
    #[serde(
        default,
        deserialize_with = "present",
        skip_serializing_if = "Option::is_none"
    )]
    pub size: Option<ExportSize>,
    #[serde(
        default,
        deserialize_with = "present",
        skip_serializing_if = "Option::is_none"
    )]
    pub suffix: Option<String>,
    #[serde(
        default,
        deserialize_with = "present",
        skip_serializing_if = "Option::is_none"
    )]
    pub contents_only: Option<bool>,
    #[serde(
        default,
        deserialize_with = "present",
        skip_serializing_if = "Option::is_none"
    )]
    pub use_absolute_bounds: Option<bool>,
    #[serde(
        default,
        deserialize_with = "present",
        skip_serializing_if = "Option::is_none"
    )]
    pub color_profile: Option<ExportColorProfile>,
    #[serde(
        default,
        deserialize_with = "present",
        skip_serializing_if = "Option::is_none"
    )]
    pub svg_outline_text: Option<bool>,
    #[serde(
        default,
        deserialize_with = "present",
        skip_serializing_if = "Option::is_none"
    )]
    pub svg_id_attribute: Option<bool>,
    #[serde(
        default,
        deserialize_with = "present",
        skip_serializing_if = "Option::is_none"
    )]
    pub svg_simplify_stroke: Option<bool>,
}

fn clamped(scale: f64) -> f64 {
    scale.clamp(SCALES.0, SCALES.1)
}

/// An export as Figma saved it, or `None` for a format OpenPencil does not export.
fn native(saved: &ExportSettings) -> Option<ExportSetting> {
    let format = match saved.image_type.as_ref()? {
        ImageType::Png => ExportFormat::Png,
        ImageType::Jpeg => ExportFormat::Jpg,
        ImageType::Svg => ExportFormat::Svg,
        ImageType::Pdf => ExportFormat::Pdf,
        ImageType::Lottie => ExportFormat::Lottie,
        ImageType::Dotlottie => ExportFormat::Dotlottie,
        _ => return None,
    };
    let (mut scale, mut size) = (1.0, None);
    if let Some(constraint) = &saved.constraint {
        let value = constraint.value;
        if !value.is_finite() {
            return None;
        }
        let side = match constraint.r#type {
            ExportConstraintType::ContentWidth => Some(ExportSide::Width),
            ExportConstraintType::ContentHeight => Some(ExportSide::Height),
            _ => None,
        };
        match side {
            Some(side) => {
                size = Some(ExportSize {
                    r#type: side,
                    value,
                });
            }
            None => scale = clamped(value),
        }
    }
    let changed = |option: Option<bool>, default: bool| option.filter(|value| *value != default);
    Some(ExportSetting {
        scale,
        format,
        size,
        suffix: saved.suffix.clone().filter(|suffix| !suffix.is_empty()),
        contents_only: changed(saved.contents_only, true),
        use_absolute_bounds: changed(saved.use_absolute_bounds, false),
        color_profile: match saved.color_profile {
            Some(model::ExportColorProfile::Srgb) => Some(ExportColorProfile::Srgb),
            Some(model::ExportColorProfile::DisplayP3V4) => Some(ExportColorProfile::DisplayP3),
            _ => None,
        },
        svg_outline_text: changed(saved.svg_outline_text, true),
        svg_id_attribute: (saved.svg_id_mode == Some(ExportSVGIDMode::Always)).then_some(true),
        svg_simplify_stroke: changed(saved.svg_force_stroke_masks.map(|masks| !masks), true),
    })
}

/// The exports OpenPencil saved, which hold formats Figma has none for, or Figma's.
pub(super) fn export_settings(record: &NodeChange) -> Vec<ExportSetting> {
    if let Some(mut saved) = plugin_data::json::<Vec<ExportSetting>>(record, "exportSettings") {
        for setting in &mut saved {
            setting.scale = clamped(setting.scale);
        }
        return saved;
    }
    record
        .export_settings()
        .into_iter()
        .flatten()
        .filter_map(native)
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn keeps_only_options_away_from_figmas_defaults() {
        let saved = ExportSettings {
            image_type: Some(ImageType::Svg),
            suffix: Some(String::new()),
            contents_only: Some(true),
            svg_force_stroke_masks: Some(true),
            ..ExportSettings::default()
        };
        let setting = native(&saved).unwrap();
        assert_eq!((setting.suffix, setting.contents_only), (None, None));
        assert_eq!(setting.svg_simplify_stroke, Some(false));
        assert_eq!(native(&ExportSettings::default()), None);
    }
}
