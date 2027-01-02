//! A record's plugin data, and what OpenPencil keeps there because Figma's format has no field for it
//! (`packages/scene-graph/src/plugin-data/`).

use open_pencil_fig::model::NodeChange;
use serde::Serialize;
use serde::de::DeserializeOwned;
use serde_json::Value;
use serde_with::skip_serializing_none;

use crate::records::Entries;

const PLUGIN_ID: &str = "open-pencil";

/// Every key OpenPencil keeps state of its own under (`OPEN_PENCIL_PLUGIN_DATA`).
const OWN_KEYS: &[&str] = &[
    "behaviour",
    "boundVariables",
    "codeComponent",
    "codeRender",
    "codeSlot",
    "codeSource",
    "comments",
    "designSystem",
    "documentId",
    "enabledLibraries",
    "exportSettings",
    "figCompression",
    "icon",
    "iconTint",
    "layoutDirection",
    "libraryLayer",
    "libraryModes",
    "librarySource",
    "lintIgnores",
    "listingPart",
    "lottie",
    "mesh",
    "modeAttribute",
    "modeConditions",
    "nodeType",
    "okhcl",
    "pageFolders",
    "publishedLibraryRevision",
    "relativeSize",
    "shader",
    "shaderFrame",
    "shapeTrack",
    "sourceLibraryPublication",
    "specBlock",
    "status",
    "statuses",
    "textDirection",
    "textPathBox",
    "textRunBindings",
    "thumbnail",
    "token",
    "webPage",
];

#[skip_serializing_none]
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PluginEntry {
    pub plugin_id: Option<String>,
    pub key: Option<String>,
    pub value: Option<String>,
}

#[skip_serializing_none]
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct RelaunchEntry {
    pub plugin_id: Option<String>,
    pub command: Option<String>,
    pub message: Option<String>,
    pub is_deleted: Option<bool>,
}

pub(super) fn entries(record: &NodeChange) -> Vec<PluginEntry> {
    record
        .plugin_data()
        .into_iter()
        .flatten()
        .map(|entry| PluginEntry {
            plugin_id: entry.plugin_id.clone(),
            key: entry.key.clone(),
            value: entry.value.clone(),
        })
        .collect()
}

/// The entries a plugin or a script set that an instance's claim names, by plugin and key
/// (`isClaimablePluginData` in `packages/scene-graph/src/instances/plugin-data.ts`).
pub fn claimed_entries(claim: &NodeChange) -> impl Iterator<Item = (&str, &str)> {
    let entries = claim.plugin_data().into_iter().flatten();
    entries
        .filter_map(|entry| Some((entry.plugin_id.as_deref()?, entry.key.as_deref()?)))
        .filter(|(plugin, key)| *plugin != PLUGIN_ID || !OWN_KEYS.contains(key))
}

pub(super) fn relaunch_entries(record: &NodeChange) -> Vec<RelaunchEntry> {
    record
        .plugin_relaunch_data()
        .into_iter()
        .flatten()
        .map(|entry| RelaunchEntry {
            plugin_id: entry.plugin_id.clone(),
            command: entry.command.clone(),
            message: entry.message.clone(),
            is_deleted: entry.is_deleted,
        })
        .collect()
}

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
