//! What other apps put on the system clipboard in types of their own, which the webview never
//! sees: layers copied in Sketch, for Paste to build as layers.

#[cfg(target_os = "macos")]
mod pasteboard;

use tauri::{Runtime, Webview};

use crate::files::grants::from_editor;

/// The pasteboard type Sketch puts copied layers under, gzip-compressed JSON
/// (`SKETCH_PASTEBOARD_TYPE` in `@open-pencil/sketch`).
#[cfg(target_os = "macos")]
const SKETCH_LAYERS: &str = "com.bohemiancoding.sketch.v3";

/// The largest Sketch copy Paste reads, 256 MiB; a bigger one is refused rather than sent to the
/// page whole.
#[cfg(target_os = "macos")]
const MAX_SKETCH_BYTES: usize = 268_435_456;

/// An error when a copy of `size` bytes is larger than `limit`.
#[cfg(target_os = "macos")]
fn within(size: usize, limit: usize) -> Result<(), String> {
    if size > limit {
        return Err(format!(
            "The layers copied in Sketch are larger than {limit} bytes."
        ));
    }
    Ok(())
}

/// The layers copied in Sketch, refused by their size before they are copied out of the
/// pasteboard, and again once read, as the pasteboard may have changed in between.
#[cfg(target_os = "macos")]
fn sketch_layers(limit: usize) -> Result<Vec<u8>, String> {
    let Some(size) = pasteboard::size(SKETCH_LAYERS) else {
        return Ok(Vec::new());
    };
    within(size, limit)?;
    let bytes = pasteboard::data(SKETCH_LAYERS).unwrap_or_default();
    within(bytes.len(), limit)?;
    Ok(bytes)
}

/// The layers copied in Sketch, as its pasteboard type holds them, or no bytes when the
/// clipboard holds none, as everywhere but macOS. Not async, so Tauri runs it on the main thread,
/// where `AppKit` reads the pasteboard.
#[tauri::command]
pub fn sketch_clipboard_layers<R: Runtime>(
    webview: Webview<R>,
) -> Result<tauri::ipc::Response, String> {
    from_editor(webview.label())?;
    #[cfg(target_os = "macos")]
    let copied = sketch_layers(MAX_SKETCH_BYTES)?;
    #[cfg(not(target_os = "macos"))]
    let copied = Vec::new();
    Ok(tauri::ipc::Response::new(copied))
}

#[cfg(test)]
#[cfg(target_os = "macos")]
mod tests {
    use super::*;

    #[test]
    fn passes_a_copy_within_the_limit_and_refuses_a_larger_one() {
        assert_eq!(within(3, 3), Ok(()));
        assert!(within(4, 3).is_err());
    }
}
