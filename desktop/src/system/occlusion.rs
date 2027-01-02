//! Keeps the editor's page counted as visible while other windows cover its window, on macOS.
//!
//! WebKit counts the page of a covered window as inactive and ends its process once its memory
//! footprint passes the inactive limit, 4 GB with one page, far below a visible page's. The page
//! then loads again without the documents it had open. Agents edit over MCP while the person works
//! in other windows, so the window is often covered while a large document is open. A minimized or
//! hidden window still counts as inactive, as WebKit decides it from the window's own state.

use objc2::runtime::NSObjectProtocol;
use objc2::{msg_send, sel};
use objc2_web_kit::WKWebView;

/// Turns WebKit's window occlusion detection off for the window's `WKWebView`.
pub fn install(window: &tauri::WebviewWindow) -> tauri::Result<()> {
    window.with_webview(|webview| {
        // SAFETY: on macOS the platform webview is the window's `WKWebView`, which outlives this
        // call on the main thread.
        let Some(webview) = (unsafe { webview.inner().cast::<WKWebView>().as_ref() }) else {
            return;
        };
        if !webview.respondsToSelector(sel!(_setWindowOcclusionDetectionEnabled:)) {
            eprintln!("[occlusion] WebKit cannot keep a covered window's page active");
            return;
        }
        // SAFETY: the method exists, as checked, and takes a BOOL.
        let () = unsafe { msg_send![webview, _setWindowOcclusionDetectionEnabled: false] };
    })
}
