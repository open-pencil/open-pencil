//! A grid's tracks as its record saves them (`packages/fig/src/node-change/grid/read.ts`). The cell
//! a layer sits in names tracks of the grid around it, so it is not a field of its record alone.

use std::collections::{HashMap, HashSet};

use open_pencil_fig::index::NO_GUID;
use open_pencil_fig::model::{
    GUIDGridTrackSizeMap, GUIDPositionMap, GridAutoTracks, GridChildAlign, GridTrackSize,
    GridTrackSizingType, NodeChange, StackMode,
};
use serde::Serialize;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "SCREAMING_SNAKE_CASE")]
pub enum TrackSizing {
    Fixed,
    Fr,
    Auto,
}

/// A row or column of a grid.
#[derive(Debug, Clone, Copy, PartialEq, Serialize)]
pub struct Track {
    pub sizing: TrackSizing,
    pub value: f64,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "SCREAMING_SNAKE_CASE")]
pub enum AutoTracks {
    None,
    Rows,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "SCREAMING_SNAKE_CASE")]
pub enum ItemsPositioning {
    Manual,
    RowAutoFlow,
}

/// Where a layer sits in its cell along one axis.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "SCREAMING_SNAKE_CASE")]
pub enum CellAlign {
    Auto,
    Min,
    Center,
    Max,
}

impl CellAlign {
    pub(super) fn of(align: Option<&GridChildAlign>) -> Self {
        match align {
            Some(GridChildAlign::Min) => Self::Min,
            Some(GridChildAlign::Center) => Self::Center,
            Some(GridChildAlign::Max) => Self::Max,
            _ => Self::Auto,
        }
    }
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Grid {
    pub grid_template_columns: Vec<Track>,
    pub grid_template_rows: Vec<Track>,
    pub grid_auto_tracks: AutoTracks,
    pub grid_items_positioning: ItemsPositioning,
}

/// A saved track as the scene keeps it, or `None` for one it cannot: Figma always writes the same
/// minimum and maximum.
fn track(size: &GridTrackSize) -> Option<Track> {
    let least = size.min_sizing.as_ref()?;
    let value = least
        .value
        .filter(|value| value.is_finite() && *value >= 0.0)?;
    if size.max_sizing.as_ref()? != least {
        return None;
    }
    match least.r#type.as_ref()? {
        GridTrackSizingType::Fixed => Some(Track {
            sizing: TrackSizing::Fixed,
            value,
        }),
        GridTrackSizingType::Flex => Some(Track {
            sizing: TrackSizing::Fr,
            value,
        }),
        #[expect(
            clippy::float_cmp,
            reason = "Figma writes exactly 1 for a track that hugs"
        )]
        GridTrackSizingType::Hug if value == 1.0 => Some(Track {
            sizing: TrackSizing::Auto,
            value: 0.0,
        }),
        _ => None,
    }
}

/// One axis's tracks in the order they show, or `None` where its two maps do not agree.
fn axis(
    order: Option<&GUIDPositionMap>,
    sizing: Option<&GUIDGridTrackSizeMap>,
) -> Option<Vec<Track>> {
    if order.is_none() && sizing.is_none() {
        return Some(Vec::new());
    }
    let mut ordered = Vec::new();
    for entry in order?.entries.as_ref()? {
        let id = entry.id.as_ref()?.packed();
        let position = entry.position.as_deref().filter(|key| !key.is_empty())?;
        if id == NO_GUID {
            return None;
        }
        ordered.push((position, id));
    }
    let sizes = sizing?.entries.as_ref()?;
    let ids: HashSet<_> = ordered.iter().map(|&(_, id)| id).collect();
    let positions: HashSet<_> = ordered.iter().map(|&(position, _)| position).collect();
    if [ids.len(), positions.len(), sizes.len()] != [ordered.len(); 3] {
        return None;
    }
    let mut size_of = HashMap::new();
    for entry in sizes {
        size_of.insert(entry.id.as_ref()?.packed(), entry.track_size.as_deref()?);
    }
    ordered.sort_unstable();
    ordered
        .iter()
        .map(|(_, id)| track(size_of.get(id)?))
        .collect()
}

impl Grid {
    /// The grid a record saves, or `None` when it saves none or one the scene cannot hold, which
    /// stays a plain frame.
    pub(super) fn of(record: &NodeChange) -> Option<Self> {
        if !matches!(record.stack_mode(), Some(StackMode::Grid)) {
            return None;
        }
        Some(Self {
            grid_template_columns: axis(record.grid_columns(), record.grid_columns_sizing())?,
            grid_template_rows: axis(record.grid_rows(), record.grid_rows_sizing())?,
            grid_auto_tracks: match record.grid_auto_tracks() {
                Some(GridAutoTracks::Rows) => AutoTracks::Rows,
                _ => AutoTracks::None,
            },
            grid_items_positioning: if record.grid_reflow_enabled() == Some(true) {
                ItemsPositioning::RowAutoFlow
            } else {
                ItemsPositioning::Manual
            },
        })
    }
}
