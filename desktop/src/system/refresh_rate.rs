//! Lets the editor draw at the display's refresh rate on macOS.
//!
//! WebKit holds a page's rendering updates, and with them `requestAnimationFrame`, near 60 fps by
//! default, even on a 120 Hz `ProMotion` display, where panning and zooming the canvas then runs
//! at half the rate Chromium gives it. Safari offers the preference as its Feature Flag "Prefer
//! Page Rendering Updates near 60fps"; `WKWebView` reaches it only through the feature list those
//! flags use, which a `WebKit` without the feature or the list leaves at its default.

use objc2::rc::Retained;
use objc2::runtime::{AnyClass, AnyObject, Bool};
use objc2::{msg_send, sel};
use objc2_foundation::{NSArray, NSString};

/// `WebKit`'s key for the preference that holds rendering near 60 fps.
const NEAR_60_FPS: &str = "PreferPageRenderingUpdatesNear60FPSEnabled";

/// Turns the 60 fps preference off in the window's `WKWebView`.
pub fn install(window: &tauri::WebviewWindow) -> tauri::Result<()> {
    window.with_webview(|webview| {
        // SAFETY: on macOS the platform webview is the window's `WKWebView`, which outlives this
        // call on the main thread.
        let Some(webview) = (unsafe { webview.inner().cast::<AnyObject>().as_ref() }) else {
            return;
        };
        if !allow_display_rate(webview) {
            eprintln!("[refresh-rate] WebKit has no {NEAR_60_FPS}; rendering stays near 60 fps");
        }
    })
}

/// Whether the preference was found and turned off.
fn allow_display_rate(webview: &AnyObject) -> bool {
    let Some(class) = AnyClass::get(c"WKPreferences") else {
        return false;
    };
    // `_features` is a class method, which the metaclass answers for.
    if !class.metaclass().responds_to(sel!(_features)) {
        return false;
    }
    // SAFETY: `_features` is a class method returning the `_WKFeature` list, and each feature
    // answers `key` with its preference key; `configuration.preferences` is the live webview's own
    // preferences object, which applies changes to its page.
    unsafe {
        let features: Retained<NSArray<AnyObject>> = msg_send![class, _features];
        let configuration: Retained<AnyObject> = msg_send![webview, configuration];
        let preferences: Retained<AnyObject> = msg_send![&*configuration, preferences];
        let settable: Bool =
            msg_send![&*preferences, respondsToSelector: sel!(_setEnabled:forFeature:)];
        if !settable.as_bool() {
            return false;
        }
        let key = NSString::from_str(NEAR_60_FPS);
        let Some(feature) = features.iter().find(|feature| {
            let candidate: Retained<NSString> = msg_send![&**feature, key];
            candidate.isEqualToString(&key)
        }) else {
            return false;
        };
        let _: () = msg_send![&*preferences, _setEnabled: Bool::NO, forFeature: &*feature];
    }
    true
}
