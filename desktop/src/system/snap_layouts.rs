//! Windows 11 shows its snap layouts when the pointer rests on a window's maximize button, which
//! it finds by hit-testing the window, never the page. The editor window has no decorations and
//! draws its own buttons in the tab bar (`src/app/shell/title-bar`), so a native window sits over
//! that maximize button and answers the hit test as one. The page reports where the button is,
//! hears from here when the pointer is over it, and leaves clicks on it to this window.

use std::sync::{Mutex, Once, PoisonError};

use tauri::{Emitter, Manager, WebviewWindow};
use windows::core::{w, PCWSTR};
use windows::Win32::Foundation::{HWND, LPARAM, LRESULT, WPARAM};
use windows::Win32::System::LibraryLoader::GetModuleHandleW;
use windows::Win32::UI::Input::KeyboardAndMouse::{
    TrackMouseEvent, TME_LEAVE, TME_NONCLIENT, TRACKMOUSEEVENT,
};
use windows::Win32::UI::WindowsAndMessaging::{
    CreateWindowExW, DefWindowProcW, DestroyWindow, GetParent, GetWindowLongPtrW, IsZoomed,
    LoadCursorW, PostMessageW, RegisterClassW, SetWindowLongPtrW, SetWindowPos, CREATESTRUCTW,
    GWLP_USERDATA, HTMAXBUTTON, HWND_TOP, IDC_ARROW, SC_MAXIMIZE, SC_RESTORE, SWP_NOACTIVATE,
    SWP_SHOWWINDOW, WM_NCCREATE, WM_NCDESTROY, WM_NCHITTEST, WM_NCLBUTTONDOWN, WM_NCLBUTTONUP,
    WM_NCMOUSELEAVE, WM_SYSCOMMAND, WNDCLASSW, WS_CHILD, WS_EX_NOACTIVATE, WS_VISIBLE,
};

const CLASS: PCWSTR = w!("OpenPencilSnapLayouts");
/// Sent to the page with `true` when the pointer comes over the button and `false` when it leaves.
const HOVER_EVENT: &str = "snap-layouts:hover";

/// The maximize button's place in the window's client area, in physical pixels.
#[derive(Clone, Copy, serde::Deserialize)]
pub struct Bounds {
    x: i32,
    y: i32,
    width: i32,
    height: i32,
}

/// The window over the maximize button, while the button is shown.
#[derive(Default)]
pub struct SnapLayouts(Mutex<Option<isize>>);

/// What the overlay's window procedure needs, owned by the overlay window.
struct Overlay {
    window: WebviewWindow,
    hovering: bool,
}

#[tauri::command]
pub fn set_maximize_button_bounds(
    window: WebviewWindow,
    bounds: Option<Bounds>,
) -> Result<(), String> {
    let parent = window.hwnd().map_err(|error| error.to_string())?.0 as isize;
    let target = window.clone();
    window
        .run_on_main_thread(move || {
            let state = target.state::<SnapLayouts>();
            let mut overlay = state.0.lock().unwrap_or_else(PoisonError::into_inner);
            if let Err(error) = place(&mut overlay, HWND(parent as _), &target, bounds) {
                eprintln!("[snap-layouts] {error}");
            }
        })
        .map_err(|error| error.to_string())
}

fn place(
    overlay: &mut Option<isize>,
    parent: HWND,
    window: &WebviewWindow,
    bounds: Option<Bounds>,
) -> windows::core::Result<()> {
    let Some(bounds) = bounds else {
        if let Some(hwnd) = overlay.take() {
            // SAFETY: the handle is the overlay this module created, on this thread.
            unsafe { DestroyWindow(HWND(hwnd as _))? };
        }
        return Ok(());
    };
    let hwnd = match *overlay {
        Some(hwnd) => HWND(hwnd as _),
        None => {
            // SAFETY: `parent` is the editor window, alive while its webview calls in.
            let hwnd = unsafe { create(parent, window.clone())? };
            *overlay = Some(hwnd.0 as isize);
            hwnd
        }
    };
    // On top of the webview, which shares the parent, each time: WebView2 can raise its own window.
    // SAFETY: the handle is the overlay this module created, on this thread.
    unsafe {
        SetWindowPos(
            hwnd,
            Some(HWND_TOP),
            bounds.x,
            bounds.y,
            bounds.width,
            bounds.height,
            SWP_NOACTIVATE | SWP_SHOWWINDOW,
        )
    }
}

/// A child of the editor window that never paints: WebView2 composites the page above the
/// window's own drawing, so the button stays visible while this window takes its hit tests. It is
/// not a layered window, which a child can be only when the app's manifest names Windows 8 or
/// later, and Tauri's names no system.
unsafe fn create(parent: HWND, window: WebviewWindow) -> windows::core::Result<HWND> {
    let instance = GetModuleHandleW(None)?;
    static REGISTER: Once = Once::new();
    REGISTER.call_once(|| {
        let class = WNDCLASSW {
            lpfnWndProc: Some(overlay_proc),
            hInstance: instance.into(),
            lpszClassName: CLASS,
            hCursor: LoadCursorW(None, IDC_ARROW).unwrap_or_default(),
            ..Default::default()
        };
        RegisterClassW(&raw const class);
    });
    let overlay = Box::into_raw(Box::new(Overlay {
        window,
        hovering: false,
    }));
    // WM_NCCREATE hands the overlay to the window, and WM_NCDESTROY frees it, which Windows sends
    // also when creation fails after WM_NCCREATE.
    let hwnd = CreateWindowExW(
        WS_EX_NOACTIVATE,
        CLASS,
        None,
        WS_CHILD | WS_VISIBLE,
        0,
        0,
        0,
        0,
        Some(parent),
        None,
        Some(instance.into()),
        Some(overlay.cast_const().cast()),
    )?;
    Ok(hwnd)
}

unsafe extern "system" fn overlay_proc(
    hwnd: HWND,
    message: u32,
    wparam: WPARAM,
    lparam: LPARAM,
) -> LRESULT {
    if message == WM_NCCREATE {
        let create = &*(lparam.0 as *const CREATESTRUCTW);
        SetWindowLongPtrW(hwnd, GWLP_USERDATA, create.lpCreateParams as isize);
        return DefWindowProcW(hwnd, message, wparam, lparam);
    }
    let overlay = GetWindowLongPtrW(hwnd, GWLP_USERDATA) as *mut Overlay;
    if overlay.is_null() {
        return DefWindowProcW(hwnd, message, wparam, lparam);
    }
    match message {
        WM_NCHITTEST => {
            let overlay = &mut *overlay;
            if !overlay.hovering {
                overlay.hovering = true;
                let _ = overlay
                    .window
                    .emit_to(overlay.window.label(), HOVER_EVENT, true);
                let mut leave = TRACKMOUSEEVENT {
                    cbSize: size_of::<TRACKMOUSEEVENT>().try_into().unwrap_or(u32::MAX),
                    dwFlags: TME_LEAVE | TME_NONCLIENT,
                    hwndTrack: hwnd,
                    dwHoverTime: 0,
                };
                let _ = TrackMouseEvent(&raw mut leave);
            }
            LRESULT(isize::try_from(HTMAXBUTTON).unwrap_or_default())
        }
        WM_NCMOUSELEAVE => {
            let overlay = &mut *overlay;
            overlay.hovering = false;
            let _ = overlay
                .window
                .emit_to(overlay.window.label(), HOVER_EVENT, false);
            LRESULT(0)
        }
        // A press on a child's maximize button would otherwise start the system's own button
        // tracking for a frame it does not have.
        WM_NCLBUTTONDOWN if wparam.0 == HTMAXBUTTON as usize => LRESULT(0),
        WM_NCLBUTTONUP if wparam.0 == HTMAXBUTTON as usize => {
            if let Ok(parent) = GetParent(hwnd) {
                let command = if IsZoomed(parent).as_bool() {
                    SC_RESTORE
                } else {
                    SC_MAXIMIZE
                };
                let _ = PostMessageW(
                    Some(parent),
                    WM_SYSCOMMAND,
                    WPARAM(command as usize),
                    LPARAM(0),
                );
            }
            LRESULT(0)
        }
        WM_NCDESTROY => {
            SetWindowLongPtrW(hwnd, GWLP_USERDATA, 0);
            drop(Box::from_raw(overlay));
            DefWindowProcW(hwnd, message, wparam, lparam)
        }
        _ => DefWindowProcW(hwnd, message, wparam, lparam),
    }
}
