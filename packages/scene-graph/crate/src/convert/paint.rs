//! A record's paints as the scene graph's fills (`convertFills` in
//! `packages/fig/src/node-change/paint.ts`).

use open_pencil_fig::index::guid_string;
use open_pencil_fig::model::{
    AssetRef, BlendMode, CodeComponentId, Color, ComponentPropAssignment, ImageScaleMode, Matrix,
    NoiseType, Paint, PaintFilterMessage, PaintType, PatternAlignment, PatternTileType, Vector,
};
use serde::Serialize;

use crate::records::id_of;
use crate::variables::Id;

pub(super) const BLACK: Color = Color {
    r: 0.0,
    g: 0.0,
    b: 0.0,
    a: 1.0,
};

/// Figma keeps contrast at 0.3 of the plugin API's value, linear over -1 to 1; the rest as they
/// are.
const PAINT_FILTER_CONTRAST: f64 = 0.3;

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct GradientStop {
    pub color: Color,
    pub position: f64,
}

/// An image's adjustments, without those at 0.
#[derive(Debug, Clone, Default, PartialEq, Serialize)]
pub struct ImageFilters {
    #[serde(skip_serializing_if = "Option::is_none")]
    pub exposure: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub contrast: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub saturation: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub temperature: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub tint: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub highlights: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub shadows: Option<f64>,
}

/// The shader a Figma shader paint or effect draws with, kept for Figma.
#[derive(Debug, Clone, Default, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Shader {
    #[serde(skip_serializing_if = "Option::is_none")]
    pub custom_effect_id: Option<Id>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub custom_effect_asset_ref: Option<AssetRef>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub component_prop_assignments: Option<Vec<ComponentPropAssignment>>,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Fill {
    pub r#type: PaintType,
    pub color: Color,
    pub opacity: f64,
    pub visible: bool,
    pub blend_mode: BlendMode,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub gradient_stops: Option<Vec<GradientStop>>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub gradient_transform: Option<Matrix>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub image_hash: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub video_hash: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub image_scale_mode: Option<ScaleMode>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub image_transform: Option<Matrix>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub image_rotation: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub filters: Option<ImageFilters>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub source_node_id: Option<Id>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub scale: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub spacing: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub pattern_spacing: Option<Vector>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub pattern_tile_type: Option<PatternTileType>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub vertical_alignment: Option<PatternAlignment>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub horizontal_alignment: Option<PatternAlignment>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub noise_type: Option<NoiseType>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub density: Option<f64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub noise_size: Option<Vector>,
    #[serde(flatten)]
    pub shader: Shader,
}

/// How an image fills its layer. Figma's `STRETCH` places the image by a transform, which the
/// scene graph calls a crop.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(untagged)]
pub enum ScaleMode {
    Crop(&'static str),
    Saved(ImageScaleMode),
}

impl ScaleMode {
    const CROP: Self = Self::Crop("CROP");

    fn of(mode: Option<&ImageScaleMode>) -> Self {
        match mode {
            None => Self::Saved(ImageScaleMode::Fill),
            Some(ImageScaleMode::Stretch) => Self::CROP,
            Some(mode) => Self::Saved(mode.clone()),
        }
    }
}

/// A number the reader keeps only when it says something: neither 0 nor NaN.
fn set(value: Option<f64>) -> Option<f64> {
    value.filter(|value| *value != 0.0 && !value.is_nan())
}

fn media_hash(hash: Option<&[u8]>) -> Option<String> {
    let hash = hash.filter(|hash| !hash.is_empty())?;
    let digits = b"0123456789abcdef";
    Some(
        hash.iter()
            .flat_map(|byte| [byte >> 4, byte & 0xf])
            .map(|nibble| char::from(digits[usize::from(nibble)]))
            .collect(),
    )
}

fn image_filters(filters: &PaintFilterMessage) -> Option<ImageFilters> {
    let kept = ImageFilters {
        exposure: set(filters.exposure),
        contrast: set(filters.contrast).map(|contrast| contrast / PAINT_FILTER_CONTRAST),
        // The schema has no saturation; vibrance is Figma's one saturation adjustment.
        saturation: set(filters.vibrance),
        temperature: set(filters.temperature),
        tint: set(filters.tint),
        highlights: set(filters.highlights),
        shadows: set(filters.shadows),
    };
    (kept != ImageFilters::default()).then_some(kept)
}

impl Shader {
    pub(super) fn of(
        id: Option<&CodeComponentId>,
        assignments: Option<&Vec<ComponentPropAssignment>>,
    ) -> Self {
        let guid = id.and_then(|id| id.guid.as_ref());
        Self {
            custom_effect_id: guid.map(id_of),
            custom_effect_asset_ref: match guid {
                Some(_) => None,
                None => id.and_then(|id| id.asset_ref.as_deref().cloned()),
            },
            component_prop_assignments: assignments.cloned(),
        }
    }
}

fn is_gradient(ty: Option<&PaintType>) -> bool {
    matches!(
        ty,
        Some(
            PaintType::GradientLinear
                | PaintType::GradientRadial
                | PaintType::GradientAngular
                | PaintType::GradientDiamond
        )
    )
}

impl Fill {
    fn of(paint: &Paint) -> Self {
        let ty = paint.r#type.as_ref();
        let stops = paint.stops.as_ref().filter(|_| is_gradient(ty));
        let video = ty == Some(&PaintType::Video);
        let media = video || ty == Some(&PaintType::Image);
        let scale_mode = media.then(|| ScaleMode::of(paint.image_scale_mode.as_ref()));
        // Figma writes an identity transform for Fill, Fit, and Tile, and ignores what a Tile
        // keeps from an earlier crop; only a crop places the image by it.
        let cropped = scale_mode == Some(ScaleMode::CROP);
        let image = paint.image.as_ref().filter(|_| media);
        let clip = paint.video.as_ref().filter(|_| video);
        Self {
            r#type: ty.cloned().unwrap_or(PaintType::Solid),
            color: paint.color.clone().unwrap_or(BLACK),
            opacity: paint.opacity.unwrap_or(1.0),
            visible: paint.visible.unwrap_or(true),
            blend_mode: paint.blend_mode.clone().unwrap_or(BlendMode::Normal),
            gradient_transform: stops.and(paint.transform.clone()),
            gradient_stops: stops.map(|stops| {
                stops
                    .iter()
                    .map(|stop| GradientStop {
                        color: stop.color.clone(),
                        position: stop.position,
                    })
                    .collect()
            }),
            image_hash: image
                .and_then(|image| media_hash(image.hash.as_ref().map(|hash| hash.as_slice()))),
            video_hash: clip
                .and_then(|video| media_hash(video.hash.as_ref().map(|hash| hash.as_slice()))),
            image_transform: paint.transform.clone().filter(|_| cropped),
            image_scale_mode: scale_mode,
            image_rotation: set(paint.rotation).filter(|_| media),
            filters: paint
                .paint_filter
                .as_deref()
                .filter(|_| media)
                .and_then(image_filters),
            source_node_id: paint
                .source_node_id
                .as_ref()
                .map(|guid| guid_string(guid.packed())),
            scale: set(paint.scale),
            spacing: set(paint.spacing),
            pattern_spacing: paint.pattern_spacing.clone(),
            pattern_tile_type: paint.pattern_tile_type.clone(),
            vertical_alignment: paint.vertical_alignment.clone(),
            horizontal_alignment: paint.horizontal_alignment.clone(),
            noise_type: paint.noise_type.clone(),
            density: paint.density,
            noise_size: paint.noise_size.clone(),
            shader: Shader::of(
                paint.custom_effect_id.as_deref(),
                paint.component_prop_assignments.as_ref(),
            ),
        }
    }
}

pub(super) fn fills(paints: Option<&Vec<Paint>>) -> Vec<Fill> {
    paints
        .map(|paints| paints.iter().map(Fill::of).collect())
        .unwrap_or_default()
}

#[cfg(test)]
mod tests {
    use super::*;
    use open_pencil_fig::model::Image;

    fn image_paint(mode: Option<ImageScaleMode>) -> Paint {
        Paint {
            r#type: Some(PaintType::Image),
            image: Some(Box::new(Image {
                hash: Some(vec![0x0a, 0xff].into()),
                ..Image::default()
            })),
            image_scale_mode: mode,
            transform: Some(Matrix {
                m00: 1.0,
                m01: 0.0,
                m02: 0.0,
                m10: 0.0,
                m11: 1.0,
                m12: 0.0,
            }),
            paint_filter: Some(Box::new(PaintFilterMessage {
                contrast: Some(0.15),
                tint: Some(0.0),
                ..PaintFilterMessage::default()
            })),
            ..Paint::default()
        }
    }

    #[test]
    fn places_only_a_cropped_image_by_its_transform() {
        let cropped = Fill::of(&image_paint(Some(ImageScaleMode::Stretch)));
        assert_eq!(cropped.image_scale_mode, Some(ScaleMode::CROP));
        assert!(cropped.image_transform.is_some());
        let filled = Fill::of(&image_paint(None));
        assert_eq!(
            filled.image_scale_mode,
            Some(ScaleMode::Saved(ImageScaleMode::Fill))
        );
        assert!(filled.image_transform.is_none());
        assert_eq!(filled.image_hash.as_deref(), Some("0aff"));
    }

    #[test]
    fn leaves_out_adjustments_at_zero() {
        let filters = Fill::of(&image_paint(None)).filters.unwrap();
        assert_eq!(filters.contrast, Some(0.5));
        assert_eq!(filters.tint, None);
    }
}
