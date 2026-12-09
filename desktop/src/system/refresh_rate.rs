//! Lets the editor draw at the display's refresh rate on macOS.
//!
//! WebKit holds a page's rendering updates, and with them `requestAnimationFrame`, near 60 fps by
//! default, even on a 120 Hz `ProMotion` display, where panning and zooming the canvas then runs
//! at half the rate Chromium gives it. Safari offers the preference as its Feature Flag "Prefer
//! Page Rendering Updates near 60fps"; `WKWebView` reaches it only through the private feature
//! list those flags use, which a `WebKit` without the feature or the list leaves at its default.

use objc2::rc::Retained;
use objc2::runtime::{AnyObject, NSObjectProtocol};
use objc2::{msg_send, sel, ClassType};
use objc2_foundation::{NSArray, NSString};
use objc2_web_kit::{WKPreferences, WKWebView};

/// `WebKit`'s key for the preference that holds rendering near 60 fps.
const NEAR_60_FPS: &str = "PreferPageRenderingUpdatesNear60FPSEnabled";

/// Turns the 60 fps preference off in the window's `WKWebView`.
pub fn install(window: &tauri::WebviewWindow) -> tauri::Result<()> {
    window.with_webview(|webview| {
        // SAFETY: on macOS the platform webview is the window's `WKWebView`, which outlives this
        // call on the main thread.
        let Some(webview) = (unsafe { webview.inner().cast::<WKWebView>().as_ref() }) else {
            return;
        };
        // SAFETY: a live web view's configuration hands back its own preferences, whose changes
        // reach its page.
        let preferences = unsafe { webview.configuration().preferences() };
        if disable_feature(&preferences, NEAR_60_FPS).is_none() {
            eprintln!("[refresh-rate] WebKit has no {NEAR_60_FPS}; rendering stays near 60 fps");
        }
    })
}

/// Turns a `WebKit` feature off, as Safari's Feature Flags do; `None` when this `WebKit` lacks
/// the feature or the way to set it.
fn disable_feature(preferences: &WKPreferences, key: &str) -> Option<()> {
    let feature = find_feature(key)?;
    if !preferences.respondsToSelector(sel!(_setEnabled:forFeature:)) {
        return None;
    }
    // SAFETY: the method exists, as checked, and takes a BOOL and one of `_features`' entries.
    let () = unsafe { msg_send![preferences, _setEnabled: false, forFeature: &*feature] };
    Some(())
}

/// The `_WKFeature` whose preference key is `key`.
fn find_feature(key: &str) -> Option<Retained<AnyObject>> {
    let class = WKPreferences::class();
    // `_features` is a class method, which the metaclass answers for.
    if !class.metaclass().responds_to(sel!(_features)) {
        return None;
    }
    // SAFETY: `_features` returns the `_WKFeature` list, and each feature answers `key` with its
    // preference key.
    let features: Retained<NSArray<AnyObject>> = unsafe { msg_send![class, _features] };
    let key = NSString::from_str(key);
    features.iter().find(|feature| {
        // SAFETY: as above.
        let candidate: Retained<NSString> = unsafe { msg_send![&**feature, key] };
        candidate.isEqualToString(&key)
    })
}
