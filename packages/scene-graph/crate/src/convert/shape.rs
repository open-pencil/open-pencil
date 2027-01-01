//! A record's corners, points, arc, per-side borders, constraints, and size limits.

use std::f64::consts::TAU;

use open_pencil_fig::model::{
    ConstraintType, NodeChange, NodeType, OptionalVector, ShapeWithTextType, Vector,
};
use serde::Serialize;

use crate::records::{finite, finite_or_zero};

/// The points Figma keeps on a polygon or star; the wire format allows far more.
const POINT_COUNT_MIN: u32 = 3;
const POINT_COUNT_MAX: u32 = 60;

const DEFAULT_STROKE_MITER_LIMIT: f64 = 4.0;

impl Constraint {
    /// The constraint as a record names it.
    pub(crate) fn saved(self) -> ConstraintType {
        match self {
            Self::Min => ConstraintType::Min,
            Self::Center => ConstraintType::Center,
            Self::Max => ConstraintType::Max,
            Self::Stretch => ConstraintType::Stretch,
            Self::Scale => ConstraintType::Scale,
        }
    }
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Arc {
    pub starting_angle: f64,
    pub ending_angle: f64,
    pub inner_radius: f64,
}

/// How a layer follows its parent when it is resized.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "SCREAMING_SNAKE_CASE")]
pub enum Constraint {
    Min,
    Center,
    Max,
    Stretch,
    Scale,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Shape {
    pub corner_radius: f64,
    pub top_left_radius: f64,
    pub top_right_radius: f64,
    pub bottom_right_radius: f64,
    pub bottom_left_radius: f64,
    pub independent_corners: bool,
    pub corner_smoothing: f64,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub point_count: Option<u32>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub star_inner_radius: Option<f64>,
    pub arc_data: Option<Arc>,
    pub dash_pattern: Vec<f64>,
    pub border_top_weight: f64,
    pub border_right_weight: f64,
    pub border_bottom_weight: f64,
    pub border_left_weight: f64,
    pub independent_stroke_weights: bool,
    pub stroke_miter_limit: f64,
    pub horizontal_constraint: Constraint,
    pub vertical_constraint: Constraint,
    pub min_width: Option<f64>,
    pub max_width: Option<f64>,
    pub min_height: Option<f64>,
    pub max_height: Option<f64>,
    pub target_aspect_ratio: Option<Vector>,
}

fn constraint(constraint: Option<&ConstraintType>) -> Constraint {
    match constraint {
        Some(ConstraintType::Center) => Constraint::Center,
        Some(ConstraintType::Max) => Constraint::Max,
        Some(ConstraintType::Stretch) => Constraint::Stretch,
        Some(ConstraintType::Scale) => Constraint::Scale,
        _ => Constraint::Min,
    }
}

fn limit(size: Option<&OptionalVector>, axis: fn(&Vector) -> f64) -> Option<f64> {
    finite(size?.value.as_ref().map(axis))
}

impl Shape {
    pub(super) fn of(record: &NodeChange) -> Self {
        let corner_radius = finite_or_zero(record.corner_radius());
        let corner = |value| finite(value).unwrap_or(corner_radius);
        let (min, max) = (record.min_size(), record.max_size());
        let minimum = |axis| limit(min, axis).filter(|value| *value > 0.0);
        let maximum = |axis| limit(max, axis).filter(|value| *value >= 0.0);
        Self {
            corner_radius,
            top_left_radius: corner(record.rectangle_top_left_corner_radius()),
            top_right_radius: corner(record.rectangle_top_right_corner_radius()),
            bottom_right_radius: corner(record.rectangle_bottom_right_corner_radius()),
            bottom_left_radius: corner(record.rectangle_bottom_left_corner_radius()),
            independent_corners: record.rectangle_corner_radii_independent().unwrap_or(false),
            corner_smoothing: finite_or_zero(record.corner_smoothing()),
            point_count: record
                .count()
                .map(|count| count.clamp(POINT_COUNT_MIN, POINT_COUNT_MAX)),
            star_inner_radius: finite(record.star_inner_scale()).map(|scale| scale.clamp(0.0, 1.0)),
            arc_data: record.arc_data().map(|arc| Arc {
                starting_angle: arc.starting_angle.unwrap_or(0.0),
                ending_angle: arc.ending_angle.unwrap_or(TAU),
                inner_radius: arc.inner_radius.unwrap_or(0.0),
            }),
            dash_pattern: record.dash_pattern().cloned().unwrap_or_default(),
            border_top_weight: finite_or_zero(record.border_top_weight()),
            border_right_weight: finite_or_zero(record.border_right_weight()),
            border_bottom_weight: finite_or_zero(record.border_bottom_weight()),
            border_left_weight: finite_or_zero(record.border_left_weight()),
            independent_stroke_weights: record.border_stroke_weights_independent().unwrap_or(false),
            stroke_miter_limit: finite(record.miter_limit()).unwrap_or(DEFAULT_STROKE_MITER_LIMIT),
            horizontal_constraint: constraint(record.horizontal_constraint()),
            vertical_constraint: constraint(record.vertical_constraint()),
            min_width: minimum(|size| size.x),
            max_width: maximum(|size| size.x),
            min_height: minimum(|size| size.y),
            max_height: maximum(|size| size.y),
            target_aspect_ratio: record
                .target_aspect_ratio()
                .and_then(|ratio| ratio.value.clone())
                .filter(|ratio| ratio.x.is_finite() && ratio.y.is_finite()),
        }
    }
}

/// A `FigJam` shape with text: its kind, the height it was given, and whether it keeps that height.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ShapeWithText {
    pub shape_with_text_type: ShapeWithTextType,
    /// Zero when it was given none.
    pub shape_user_height: f64,
    pub shape_truncates: bool,
}

impl ShapeWithText {
    /// `None` for a record of any other type.
    pub(super) fn of(record: &NodeChange) -> Option<Self> {
        (record.r#type() == Some(&NodeType::ShapeWithText)).then(|| Self {
            shape_with_text_type: record
                .shape_with_text_type()
                .filter(|kind| !matches!(kind, ShapeWithTextType::Unlisted(_)))
                .cloned()
                .unwrap_or(ShapeWithTextType::Square),
            shape_user_height: finite(record.shape_user_height())
                .map_or(0.0, |height| height.max(0.0)),
            shape_truncates: record.shape_truncates() == Some(true),
        })
    }
}
