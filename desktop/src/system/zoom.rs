//! Window zoom on macOS that the page follows.
//!
//! The green button, a title-bar double click, Window ▸ Zoom, and Tauri's maximize all end in
//! `-[NSWindow zoom:]`, which moves the window with `setFrame:display:animate:`. That animation
//! blocks: `AppKit` runs the main thread in a private run-loop mode until the window reaches its
//! new size, and `WebKit` hands each frame it draws to the main thread in the ordinary modes, so
//! the page stayed at its old size, stretched or clipped, until the animation ended.
//!
//! The window's animator makes the same change from the ordinary run loop, so the page lays out
//! again at every step, as it does while the window is dragged larger. tao's window class gets an
//! override of `setFrame:display:animate:` that sends animated changes there, for `AppKit`'s own
//! duration; `AppKit` still decides the zoomed frame and keeps the one it restores to.

use objc2::rc::Retained;
use objc2::runtime::{AnyClass, Bool, Imp, Sel};
use objc2::{ffi, msg_send, sel, ClassType};
use objc2_app_kit::{NSAnimationContext, NSWindow, NSWindowStyleMask};
use objc2_foundation::NSRect;
use objc2_quartz_core::{kCAMediaTimingFunctionEaseInEaseOut, CAMediaTimingFunction};

type SetFrame = extern "C-unwind" fn(&NSWindow, Sel, NSRect, Bool, Bool);

/// Overrides `setFrame:display:animate:` on tao's `NSWindow` subclass, which every window of the
/// app is. Call once the first window exists, so the class is registered. A tao whose class is
/// named differently, or overrides the method itself, keeps `AppKit`'s animation.
pub fn install() {
    let Some(class) = AnyClass::get(c"TaoWindow") else {
        eprintln!("[zoom] no TaoWindow class; window zoom keeps AppKit's animation");
        return;
    };
    // The override calls `NSWindow`'s method directly, so nothing may sit between them.
    if class.superclass() != Some(NSWindow::class()) {
        eprintln!("[zoom] TaoWindow does not subclass NSWindow; window zoom unchanged");
        return;
    }
    let selector = sel!(setFrame:display:animate:);
    let Some(native) = NSWindow::class().instance_method(selector) else {
        return;
    };
    // SAFETY: `set_frame` has the signature of `NSWindow`'s method, so it takes that method's type
    // encoding, and adding a method to a registered class is thread-safe.
    let added = unsafe {
        let types = ffi::method_getTypeEncoding(native);
        let imp = std::mem::transmute::<SetFrame, Imp>(set_frame);
        ffi::class_addMethod(std::ptr::from_ref(class).cast_mut(), selector, imp, types)
    };
    if !added.as_bool() {
        eprintln!("[zoom] TaoWindow has its own setFrame:display:animate:; window zoom unchanged");
    }
}

/// Animated frame changes go through the animator; the rest, and full screen and a live resize,
/// which `AppKit` drives itself, go to `NSWindow` as before.
extern "C-unwind" fn set_frame(
    window: &NSWindow,
    _: Sel,
    frame: NSRect,
    display: Bool,
    animate: Bool,
) {
    let full_screen = window.styleMask().contains(NSWindowStyleMask::FullScreen);
    if animate.as_bool() && !full_screen && !window.inLiveResize() {
        animate_to(window, frame, display.as_bool());
        return;
    }
    // SAFETY: `NSWindow` implements the method with these arguments.
    unsafe {
        let () = msg_send![
            super(window, NSWindow::class()),
            setFrame: frame,
            display: display,
            animate: animate
        ];
    }
}

/// Moves `window` to `frame` through its animator, over the time `AppKit` gives that change.
fn animate_to(window: &NSWindow, frame: NSRect, display: bool) {
    // SAFETY: the name is one of Core Animation's predefined timing functions.
    let ease =
        unsafe { CAMediaTimingFunction::functionWithName(kCAMediaTimingFunctionEaseInEaseOut) };
    // SAFETY: a window's animator is a proxy that answers the window's methods.
    let animator: Retained<NSWindow> = unsafe { msg_send![window, animator] };

    NSAnimationContext::beginGrouping();
    let context = NSAnimationContext::currentContext();
    context.setDuration(window.animationResizeTime(frame));
    context.setTimingFunction(Some(&ease));
    animator.setFrame_display(frame, display);
    NSAnimationContext::endGrouping();
}
