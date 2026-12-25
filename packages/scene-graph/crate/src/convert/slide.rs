//! What a slide keeps besides its layers (`packages/fig/src/node-change/slides/`).

mod notes;
mod transition;

pub use transition::{Timing, Transition};

use open_pencil_fig::model::{NodeChange, NodeType};
use serde::Serialize;

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct Slide {
    pub skipped: bool,
    /// The speaker's notes as plain text.
    pub notes: String,
    pub transition: Option<Transition>,
}

/// `None` for a record that is no slide.
pub(super) fn slide(record: &NodeChange) -> Option<Slide> {
    (record.r#type() == Some(&NodeType::Slide)).then(|| Slide {
        skipped: record.is_skipped_slide() == Some(true),
        notes: record
            .slide_speaker_notes()
            .and_then(|notes| notes::plain(notes))
            .unwrap_or_default(),
        transition: transition::transition(record),
    })
}
