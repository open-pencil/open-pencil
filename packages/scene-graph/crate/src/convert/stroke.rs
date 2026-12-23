//! A record's strokes (`convertStrokes` in `packages/fig/src/node-change/paint.ts`).

use open_pencil_fig::model::{NodeChange, StrokeAlign, StrokeCap, StrokeJoin};
use serde::Serialize;

use super::paint::{Fill, fills};
use super::{Shape, Vector};
use crate::records::finite;

/// A stroke: a paint with the layer's stroke settings, which the scene graph keeps on each.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Stroke {
    #[serde(flatten)]
    pub paint: Fill,
    pub weight: f64,
    pub align: StrokeAlign,
    pub cap: StrokeCap,
    pub join: StrokeJoin,
    pub dash_pattern: Vec<f64>,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Strokes {
    pub strokes: Vec<Stroke>,
    pub stroke_weight: f64,
    pub stroke_align: StrokeAlign,
    pub stroke_cap: StrokeCap,
    pub stroke_join: StrokeJoin,
}

impl Strokes {
    pub(super) fn of(record: &NodeChange, shape: &Shape, vector: &Vector) -> Self {
        let weight = finite(record.stroke_weight()).unwrap_or(1.0);
        // Figma leaves out the centered default.
        let align = record
            .stroke_align()
            .filter(|align| matches!(align, StrokeAlign::Inside | StrokeAlign::Outside))
            .cloned()
            .unwrap_or(StrokeAlign::Center);
        let cap = record.stroke_cap().cloned().unwrap_or(StrokeCap::None);
        let join = record
            .stroke_join()
            .or_else(|| vector.vertex_join())
            .cloned()
            .unwrap_or(StrokeJoin::Miter);
        Self {
            strokes: fills(record.stroke_paints())
                .into_iter()
                .map(|paint| Stroke {
                    paint,
                    weight,
                    align: align.clone(),
                    cap: cap.clone(),
                    join: join.clone(),
                    dash_pattern: shape.dash_pattern.clone(),
                })
                .collect(),
            stroke_weight: weight,
            stroke_align: align,
            stroke_cap: cap,
            stroke_join: join,
        }
    }
}
