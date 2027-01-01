//! Sizes a layer has as a share of its parent or the viewport, which count while Figma's own size
//! still is the one they laid out at (`packages/fig/src/node-change/relative-size.ts`).

use open_pencil_fig::model::NodeChange;
use serde::{Deserialize, Serialize};
use serde_with::rust::unwrap_or_skip;

use super::plugin_data;

/// How far a saved size may drift and still match, once both are 32-bit floats.
const SIZE_TOLERANCE: f64 = 0.01;
/// The largest share of its basis a relative size may take, in percent.
const MAX_PERCENT: f64 = 10_000.0;
/// The largest size a layout value may carry, in pixels.
pub(crate) const MAX_LENGTH: f64 = 1_000_000.0;

/// What a relative size is a share of.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "UPPERCASE")]
pub enum Basis {
    Parent,
    Viewport,
}

/// A size as a percentage of its basis.
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct RelativeSize {
    pub percent: f64,
    pub basis: Basis,
}

/// A relative size with the size it laid out at when saved.
#[derive(Deserialize)]
struct SavedSize {
    percent: f64,
    basis: Basis,
    size: f64,
}

#[derive(Deserialize)]
struct SavedSizes {
    #[serde(default, deserialize_with = "unwrap_or_skip::deserialize")]
    width: Option<SavedSize>,
    #[serde(default, deserialize_with = "unwrap_or_skip::deserialize")]
    height: Option<SavedSize>,
}

impl SavedSize {
    fn is_valid(&self) -> bool {
        (0.0..=MAX_PERCENT).contains(&self.percent) && (0.0..=MAX_LENGTH).contains(&self.size)
    }

    /// The share, while the record's size still is the one it laid out at.
    #[expect(
        clippy::cast_possible_truncation,
        reason = "a file holds sizes as 32-bit floats"
    )]
    fn matching(self, size: Option<f64>) -> Option<RelativeSize> {
        let stored = |size: f64| f64::from(size as f32);
        ((stored(self.size) - stored(size?)).abs() <= SIZE_TOLERANCE).then_some(RelativeSize {
            percent: self.percent,
            basis: self.basis,
        })
    }
}

pub(super) fn relative_sizes(record: &NodeChange) -> (Option<RelativeSize>, Option<RelativeSize>) {
    let saved = plugin_data::json::<SavedSizes>(record, "relativeSize").filter(|saved| {
        [&saved.width, &saved.height]
            .into_iter()
            .flatten()
            .all(SavedSize::is_valid)
    });
    let Some(saved) = saved else {
        return (None, None);
    };
    let size = record.size();
    (
        saved
            .width
            .and_then(|width| width.matching(size.map(|size| size.x))),
        saved
            .height
            .and_then(|height| height.matching(size.map(|size| size.y))),
    )
}
