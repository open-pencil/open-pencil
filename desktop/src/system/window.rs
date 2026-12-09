use objc2_foundation::{ns_string, NSDictionary, NSNumber, NSUserDefaults};
use tauri::Manager;

/// Seconds `AppKit` spends animating a window to a new frame.
const WINDOW_RESIZE_SECONDS: f64 = 0.001;

/// Zooming the window (the green button, a title-bar double click) resizes it in one step. While
/// `AppKit` animates the frame, `WebKit` keeps showing the page at its old size, clipped or
/// stretched, until the animation ends; without it the page catches up a frame later. The value
/// is registered rather than written, so it lasts only the process and a value the user set for
/// the app still wins.
pub fn skip_resize_animation() {
    let defaults = NSUserDefaults::standardUserDefaults();
    let seconds = NSNumber::new_f64(WINDOW_RESIZE_SECONDS);
    let registration =
        NSDictionary::from_slices(&[ns_string!("NSWindowResizeTime")], &[seconds.as_ref()]);
    // SAFETY: the dictionary maps a string key to a number, as `registerDefaults:` expects.
    unsafe { defaults.registerDefaults(&registration) };
}

pub fn show_main_window<R: tauri::Runtime>(app: &tauri::AppHandle<R>) {
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.unminimize();
        let _ = window.show();
        let _ = window.set_focus();
    }
}

/// WebKit ended the editor's page process, as a crash in its JavaScript engine does: the page
/// loads again, so the window is not left blank and the new page offers the work its recovery
/// copies kept (#1977). Tauri's default handler does nothing when it finds its window table
/// borrowed; this hook is handed the webview itself.
pub fn reload_after_page_process_ended<R: tauri::Runtime>(webview: &tauri::Webview<R>) {
    eprintln!(
        "[webview] the page process of {} ended; reloading",
        webview.label()
    );
    if let Err(error) = webview.reload() {
        eprintln!("[webview] could not reload {}: {error}", webview.label());
    }
}
