//! How a frame's timeline plays.

use open_pencil_fig::model::NodeChange;
use serde::Serialize;

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Timeline {
    /// In seconds.
    pub duration: f64,
    pub autoplay: bool,
    pub r#loop: bool,
    pub muted: bool,
}

/// A file keeps the duration only when it is not the default two seconds, and the switches beside
/// the frame's video settings.
pub(super) fn timeline(record: &NodeChange) -> Option<Timeline> {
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
