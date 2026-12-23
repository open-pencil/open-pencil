//! What a layer keeps that Figma has no field for, or a narrower one: OpenPencil's plugin data
//! holds it, and it counts while Figma's own field still agrees with it.

use open_pencil_fig::model::{NodeChange, SectionStatus};
use serde::{Deserialize, Serialize};
use serde_json::Value;

use super::plugin_data::{self, present};

/// How far a saved size may drift and still match, once both are 32-bit floats.
const SIZE_TOLERANCE: f64 = 0.01;
/// The largest share of its basis a relative size may take, in percent.
const MAX_PERCENT: f64 = 10_000.0;
/// The largest size a layout value may carry, in pixels.
const MAX_LENGTH: f64 = 1_000_000.0;
const MAX_LIBRARY_LAYER_ID: usize = 1024;

const READY_FOR_DEV: &str = "ready-for-dev";
const COMPLETED: &str = "completed";

/// How a frame's timeline plays.
#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Timeline {
    /// In seconds.
    pub duration: f64,
    pub autoplay: bool,
    pub r#loop: bool,
    pub muted: bool,
}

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

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LibraryIdentity {
    pub library_id: String,
    pub asset_key: String,
    pub revision_id: String,
}

/// The library asset a layer was inserted from.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LibrarySource {
    pub identity: LibraryIdentity,
    pub source_node_id: Option<String>,
    pub read_only: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub content_hash: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PluginEntry {
    #[serde(skip_serializing_if = "Option::is_none")]
    pub plugin_id: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub key: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub value: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RelaunchEntry {
    #[serde(skip_serializing_if = "Option::is_none")]
    pub plugin_id: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub command: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub message: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub is_deleted: Option<bool>,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Saved {
    pub status: Option<String>,
    pub relative_width: Option<RelativeSize>,
    pub relative_height: Option<RelativeSize>,
    pub timeline: Option<Timeline>,
    pub plugin_data: Vec<PluginEntry>,
    pub plugin_relaunch_data: Vec<RelaunchEntry>,
    pub library_source: Option<LibrarySource>,
    pub library_layer_id: Option<String>,
}

/// The status Figma's own field gives, as OpenPencil names it.
fn figma_status(record: &NodeChange) -> Option<String> {
    let figma = match record.section_status_info()?.status {
        Some(SectionStatus::Build) => Some(READY_FOR_DEV),
        Some(SectionStatus::Completed) => Some(COMPLETED),
        _ => None,
    };
    figma.map(str::to_owned)
}

/// Figma keeps only two statuses; the plugin data names any. Once someone changed the status in
/// Figma, the two disagree and Figma's counts.
fn status(record: &NodeChange) -> Option<String> {
    let figma = figma_status(record);
    let known = |state: &str| [READY_FOR_DEV, COMPLETED].contains(&state);
    plugin_data::json::<String>(record, "status")
        .filter(|state| !state.is_empty())
        .filter(|state| figma.as_deref() == Some(state.as_str()).filter(|state| known(state)))
        .or(figma)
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
    #[serde(default, deserialize_with = "present")]
    width: Option<SavedSize>,
    #[serde(default, deserialize_with = "present")]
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

fn relative_sizes(record: &NodeChange) -> (Option<RelativeSize>, Option<RelativeSize>) {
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

/// A file keeps the duration only when it is not the default two seconds, and the switches beside
/// the frame's video settings.
fn timeline(record: &NodeChange) -> Option<Timeline> {
    let duration = record.timeline_duration();
    let playback = record.video_playback();
    if duration.is_none() && playback.is_none() {
        return None;
    }
    #[expect(
        clippy::cast_precision_loss,
        reason = "no timeline is long enough to lose a microsecond"
    )]
    let seconds = |microseconds: u64| microseconds as f64 / 1_000_000.0;
    let switch = |value: Option<bool>, default| value.unwrap_or(default);
    Some(Timeline {
        duration: duration.map_or(2.0, seconds),
        autoplay: switch(playback.and_then(|playback| playback.autoplay), true),
        r#loop: switch(playback.and_then(|playback| playback.media_loop), true),
        muted: switch(playback.and_then(|playback| playback.muted), false),
    })
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct SavedSource {
    identity: LibraryIdentity,
    #[serde(default)]
    source_node_id: Value,
    #[serde(default)]
    read_only: Value,
    #[serde(default)]
    content_hash: Value,
}

fn library_source(record: &NodeChange) -> Option<LibrarySource> {
    let saved: SavedSource = plugin_data::json(record, "librarySource")?;
    let text = |value: Value| match value {
        Value::String(text) => Some(text),
        _ => None,
    };
    Some(LibrarySource {
        identity: saved.identity,
        source_node_id: text(saved.source_node_id),
        read_only: saved.read_only == Value::Bool(true),
        content_hash: text(saved.content_hash),
    })
}

impl Saved {
    pub(super) fn of(record: &NodeChange) -> Self {
        let (relative_width, relative_height) = relative_sizes(record);
        Self {
            status: status(record),
            relative_width,
            relative_height,
            timeline: timeline(record),
            plugin_data: record
                .plugin_data()
                .into_iter()
                .flatten()
                .map(|entry| PluginEntry {
                    plugin_id: entry.plugin_id.clone(),
                    key: entry.key.clone(),
                    value: entry.value.clone(),
                })
                .collect(),
            plugin_relaunch_data: record
                .plugin_relaunch_data()
                .into_iter()
                .flatten()
                .map(|entry| RelaunchEntry {
                    plugin_id: entry.plugin_id.clone(),
                    command: entry.command.clone(),
                    message: entry.message.clone(),
                    is_deleted: entry.is_deleted,
                })
                .collect(),
            library_source: library_source(record),
            library_layer_id: plugin_data::json::<String>(record, "libraryLayer")
                .filter(|id| !id.is_empty() && id.encode_utf16().count() <= MAX_LIBRARY_LAYER_ID),
        }
    }
}
