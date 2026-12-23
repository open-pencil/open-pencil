//! A page's ruler guides and a frame's layout guides (`packages/fig/src/node-change/canvas-guides.ts`
//! and `convertLayoutGrids`).

use open_pencil_fig::model::{Axis, Color, GUID, LayoutGrid, NodeChange};
use serde::Serialize;

const TRANSPARENT: Color = Color {
    r: 0.0,
    g: 0.0,
    b: 0.0,
    a: 0.0,
};

/// A ruler guide.
#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Guide {
    pub id: String,
    pub axis: &'static str,
    pub position: f64,
    #[serde(skip_serializing_if = "Option::is_none")]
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
                    Axis::X => "x",
                    Axis::Y => "y",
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
