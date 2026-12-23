//! A layer's development status (`packages/fig/src/node-change/status.ts`).

use open_pencil_fig::model::{NodeChange, SectionStatus};

use super::plugin_data;

const READY_FOR_DEV: &str = "ready-for-dev";
const COMPLETED: &str = "completed";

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
pub(super) fn status(record: &NodeChange) -> Option<String> {
    let figma = figma_status(record);
    let known = |state: &str| [READY_FOR_DEV, COMPLETED].contains(&state);
    plugin_data::json::<String>(record, "status")
        .filter(|state| !state.is_empty())
        .filter(|state| figma.as_deref() == Some(state.as_str()).filter(|state| known(state)))
        .or(figma)
}
