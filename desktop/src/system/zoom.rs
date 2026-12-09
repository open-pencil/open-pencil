//! Window zoom on macOS that the page can follow. The green button, a title-bar double click,
//! Window ▸ Zoom, and Tauri's maximize all end in `-[NSWindow zoom:]`, which moves the window with
//! `setFrame:display:animate:`. That animation blocks: `AppKit` runs the main thread in a private
//! run-loop mode until the window reaches its new size, and `WebKit` hands each frame it draws to
//! the main thread in the ordinary modes, so the page stayed at its old size, stretched or clipped,
//! until the animation ended and then snapped into place.
//!
//! The override below sends animated frame changes through the window's animator instead, for
//! `AppKit`'s own duration, eased in and out. The animator moves the window from the ordinary run
//! loop, so the page lays out again at every step, as it does while the window is dragged larger.
//! `AppKit` still decides the zoomed frame and keeps the one it restores to. Frame changes that do
//! not animate, full screen, and a live resize stay with `AppKit`.

use std::ffi::CStr;
use std::sync::OnceLock;

use objc2::ffi;
use objc2::rc::Retained;
use objc2::runtime::{AnyClass, Bool, Imp, Sel};
use objc2::{msg_send, sel};
use objc2_app_kit::{NSAnimationContext, NSWindow, NSWindowStyleMask};
use objc2_foundation::NSRect;
use objc2_quartz_core::{kCAMediaTimingFunctionEaseInEaseOut, CAMediaTimingFunction};

/// tao's `NSWindow` subclass, which every window of the app is.
const WINDOW_CLASS: &CStr = c"TaoWindow";

/// `NSWindow`, whose `setFrame:display:animate:` handles what the override leaves to `AppKit`.
static SUPERCLASS: OnceLock<&'static AnyClass> = OnceLock::new();

type SetFrame = extern "C-unwind" fn(&NSWindow, Sel, NSRect, Bool, Bool);

/// Installs the override on tao's window class, once, after the first window exists. A tao that
/// renames its class or overrides the method itself leaves zoom to `AppKit`, as before.
pub fn follow_zoom_with_page() {
    let Some(class) = AnyClass::get(WINDOW_CLASS) else {
        eprintln!("[zoom] no {WINDOW_CLASS:?} class; window zoom keeps AppKit's animation");
        return;
    };
    let Some(superclass) = class.superclass() else {
        return;
    };
    let selector = sel!(setFrame:display:animate:);
    let Some(inherited) = superclass.instance_method(selector) else {
        return;
    };
    if SUPERCLASS.set(superclass).is_err() {
        return;
    }
    // SAFETY: `inherited` is a live method of a registered class, and the override has its
    // signature, so it takes its type encoding; adding a method to a class is thread-safe.
    let added = unsafe {
        let types = ffi::method_getTypeEncoding(inherited);
        let imp = std::mem::transmute::<SetFrame, Imp>(set_frame);
        ffi::class_addMethod(std::ptr::from_ref(class).cast_mut(), selector, imp, types)
    };
    if !added.as_bool() {
        eprintln!("[zoom] {WINDOW_CLASS:?} has its own setFrame:display:animate:; zoom unchanged");
    }
}

extern "C-unwind" fn set_frame(
    window: &NSWindow,
    _: Sel,
    frame: NSRect,
    display: Bool,
    animate: Bool,
) {
    let Some(&superclass) = SUPERCLASS.get() else {
        return;
    };
    let full_screen = window.styleMask().contains(NSWindowStyleMask::FullScreen);
    if !animate.as_bool() || full_screen || window.inLiveResize() {
        // SAFETY: the superclass is `NSWindow`, which implements the method with these arguments.
        unsafe {
            let () = msg_send![super(window, superclass), setFrame: frame, display: display, animate: animate];
        }
        return;
    }
    let duration = window.animationResizeTime(frame);
    NSAnimationContext::beginGrouping();
    let context = NSAnimationContext::currentContext();
    context.setDuration(duration);
    // SAFETY: the name is one of Core Animation's predefined timing functions.
    let ease =
        unsafe { CAMediaTimingFunction::functionWithName(kCAMediaTimingFunctionEaseInEaseOut) };
    context.setTimingFunction(Some(&ease));
    // SAFETY: a window's animator is a proxy of the window that answers its methods.
    let animator: Retained<NSWindow> = unsafe { msg_send![window, animator] };
    animator.setFrame_display(frame, display.as_bool());
    NSAnimationContext::endGrouping();
}
