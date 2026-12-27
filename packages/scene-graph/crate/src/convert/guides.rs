//! A page's ruler guides and a frame's layout guides (`packages/fig/src/node-change/canvas-guides.ts`
//! and `convertLayoutGrids`).

use open_pencil_fig::model::{Axis, Color, GUID, LayoutGrid, NodeChange};
use serde::Serialize;
use serde_with::skip_serializing_none;

const TRANSPARENT: Color = Color {
    r: 0.0,
    g: 0.0,
    b: 0.0,
    a: 0.0,
};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum GuideAxis {
    X,
    Y,
}

/// A ruler guide.
#[skip_serializing_none]
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Guide {
    pub id: String,
    pub axis: GuideAxis,
    pub position: f64,
    pub fig_guid: Option<GUID>,
}

pub(super) fn guides(record: &NodeChange) -> Vec<Guide> {
    record
        .guides()
        .into_iter()
        .flatten()
        .enumerate()
        .filter_map(|(index, guide)| {
            Some(Guide {
                id: guide.guid.as_ref().map_or_else(
                    || format!("guide:{index}"),
                    |guid| format!("fig-guide:{}:{}", guid.session_id, guid.local_id),
                ),
                axis: match guide.axis.as_ref()? {
                    Axis::X => GuideAxis::X,
                    Axis::Y => GuideAxis::Y,
                    Axis::Unlisted(_) => return None,
                },
                position: guide.offset.filter(|offset| offset.is_finite())?,
                fig_guid: guide.guid.clone(),
            })
        })
        .collect()
}

/// The layout guides, as Figma saves them. It drops one without an alignment and shows one
/// without a color as transparent.
pub(super) fn layout_grids(record: &NodeChange) -> Vec<LayoutGrid> {
    record
        .layout_grids()
        .into_iter()
        .flatten()
        .filter(|grid| grid.r#type.is_some())
        .cloned()
        .map(|mut grid| {
            grid.color.get_or_insert(TRANSPARENT);
            grid
        })
        .collect()
}
