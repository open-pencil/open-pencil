//! What OpenPencil keeps in a record's plugin data because Figma's format has no field for it
//! (`packages/scene-graph/src/plugin-data/`).

use open_pencil_fig::model::NodeChange;
use serde::Serialize;
use serde::de::DeserializeOwned;
use serde_json::Value;

use super::component::Entries;

const PLUGIN_ID: &str = "open-pencil";

/// The value OpenPencil saved under `key`, as text.
pub(super) fn text<'a>(record: &'a NodeChange, key: &str) -> Option<&'a str> {
    record
        .plugin_data()?
        .iter()
        .find(|entry| {
            entry.plugin_id.as_deref() == Some(PLUGIN_ID) && entry.key.as_deref() == Some(key)
        })?
        .value
        .as_deref()
}

/// The value OpenPencil saved under `key` as JSON, or `None` where it is not of the type asked for.
pub(super) fn json<T: DeserializeOwned>(record: &NodeChange, key: &str) -> Option<T> {
    serde_json::from_str(text(record, key)?).ok()
}

/// The text entries of a JSON object; its other entries are dropped.
pub(super) fn texts(value: Value) -> Option<Entries> {
    let Value::Object(entries) = value else {
        return None;
    };
    Some(
        entries
            .into_iter()
            .filter_map(|(key, value)| match value {
                Value::String(text) => Some((key, text)),
                _ => None,
            })
            .collect(),
    )
}

/// Which way text or layers run; `Auto` follows the content or the parent.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "SCREAMING_SNAKE_CASE")]
pub enum Direction {
    Auto,
    Ltr,
    Rtl,
}

/// The direction saved under `key`, or `AUTO`.
pub(super) fn direction(record: &NodeChange, key: &str) -> Direction {
    match text(record, key) {
        Some("LTR") => Direction::Ltr,
        Some("RTL") => Direction::Rtl,
        _ => Direction::Auto,
    }
}
