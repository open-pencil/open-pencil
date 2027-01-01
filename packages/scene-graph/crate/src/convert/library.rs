//! The library asset a layer came from, which OpenPencil keeps in its plugin data.

use open_pencil_fig::model::NodeChange;
use serde::{Deserialize, Serialize};
use serde_json::Value;

use super::plugin_data;

const MAX_LIBRARY_LAYER_ID: usize = 1024;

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

pub(super) fn library_source(record: &NodeChange) -> Option<LibrarySource> {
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

/// The layer's id in its library.
pub(super) fn library_layer_id(record: &NodeChange) -> Option<String> {
    plugin_data::json::<String>(record, "libraryLayer")
        .filter(|id| !id.is_empty() && id.encode_utf16().count() <= MAX_LIBRARY_LAYER_ID)
}
