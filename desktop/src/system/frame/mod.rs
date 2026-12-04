//! The editor window's frame on Linux. In the compact title bar the tab bar is the title bar
//! (`src/app/shell/title-bar`), and GTK still draws the window around it: its title bar is
//! replaced by an empty widget, so GTK keeps the theme's client-side frame, with its shadow,
//! rounded corners, resize edges, and focus state, while the page fills the window. Turning
//! decorations off instead leaves a bare rectangle that no theme draws.
//!
//! GTK swaps a title bar only on a window that is not realized, so the choice is kept in the app's
//! data folder and applied before the window first shows; a swap later hides the window briefly.

#[cfg(target_os = "linux")]
pub mod buttons;

use std::path::Path;
#[cfg(target_os = "linux")]
use std::sync::Mutex;

/// The file whose presence says the window opens with the system's title bar; the compact frame
/// is the default, as the page's setting is (`src/app/settings/preferences/store.ts`).
const SYSTEM_FILE: &str = "system-window-frame";

/// Whether the last choice, kept in `directory`, was the compact frame.
#[cfg(any(target_os = "linux", test))]
pub fn remembered_compact(directory: &Path) -> bool {
    !directory.join(SYSTEM_FILE).exists()
}

/// Keeps the choice in `directory` for the next launch.
fn remember_compact(directory: &Path, compact: bool) -> std::io::Result<()> {
    let file = directory.join(SYSTEM_FILE);
    if compact {
        match std::fs::remove_file(file) {
            Err(error) if error.kind() != std::io::ErrorKind::NotFound => Err(error),
            _ => Ok(()),
        }
    } else {
        std::fs::create_dir_all(directory)?;
        std::fs::write(file, b"")
    }
}

/// Gives the main window the compact frame, or GTK's own title bar back, and keeps the choice.
#[tauri::command]
pub fn set_compact_window_frame<R: tauri::Runtime>(
    window: tauri::WebviewWindow<R>,
    compact: bool,
) -> tauri::Result<()> {
    use tauri::Manager;

    let directory = window.path().app_data_dir()?;
    remember_compact(&directory, compact)?;
    #[cfg(target_os = "linux")]
    {
        // GTK objects stay on the main thread, so the window is found there.
        let main = window.clone();
        window.run_on_main_thread(move || {
            if let Ok(gtk_window) = main.gtk_window() {
                apply(&gtk_window, compact);
            }
        })?;
    }
    Ok(())
}

/// The window's style class in the compact frame, which the corners are drawn for (`install`).
#[cfg(target_os = "linux")]
const COMPACT_CLASS: &str = "openpencil-compact";

/// The theme's window shape, filled, for the mask that cuts the page's corners.
#[cfg(target_os = "linux")]
const SHAPE_CSS: &str = "decoration { background-color: black; background-image: none; \
    box-shadow: none; border-color: transparent; }";

/// How far into the window from each corner its shape is cut, in pixels: past any theme's window
/// radius (Orchis's is 18), so each corner is redrawn on its own instead of the whole window.
#[cfg(target_os = "linux")]
const CORNER_REACH: f64 = 48.0;

/// The theme's window shadow and outline without its background, which would cover the page.
#[cfg(target_os = "linux")]
const SHADOW_CSS: &str = "decoration { background-color: transparent; background-image: none; }";

/// Gives the compact frame the theme's corners. GTK draws the frame's shadow around the window,
/// rounded as the theme says, and then the page paints its whole rectangle over the corners; so
/// once the page has painted, its corners are cut to the theme's shape and the shadow is drawn
/// again where they were. A maximized or tiled window gets the theme's square corners, and the
/// shape and shadow follow the theme and the window's focus as GTK's own title bars do.
#[cfg(target_os = "linux")]
pub fn install<R: tauri::Runtime>(window: &tauri::WebviewWindow<R>) -> tauri::Result<()> {
    use gtk::glib::ToValue;
    use gtk::prelude::{CssProviderExt, ObjectExt};

    let shape = gtk::CssProvider::new();
    let shadow = gtk::CssProvider::new();
    for (provider, css) in [(&shape, SHAPE_CSS), (&shadow, SHADOW_CSS)] {
        if let Err(error) = provider.load_from_data(css.as_bytes()) {
            eprintln!("[frame] the window corner style did not load: {error}");
        }
    }
    window
        .gtk_window()?
        .connect_local("draw", true, move |values| {
            let window = values.first()?.get::<gtk::ApplicationWindow>().ok()?;
            let cr = values.get(1)?.get::<gtk::cairo::Context>().ok()?;
            draw_corners(&window, &cr, &shape, &shadow);
            Some(false.to_value())
        });
    Ok(())
}

#[cfg(target_os = "linux")]
fn draw_corners(
    window: &gtk::ApplicationWindow,
    cr: &gtk::cairo::Context,
    shape: &gtk::CssProvider,
    shadow: &gtk::CssProvider,
) {
    use gtk::prelude::{BinExt, StyleContextExt, WidgetExt};

    if !window.style_context().has_class(COMPACT_CLASS) {
        return;
    }
    let (Some(surface), Some(child)) = (window.window(), window.child()) else {
        return;
    };
    if !gtk::cairo_should_draw_window(cr, &surface) {
        return;
    }
    // The window's content, below its hidden title bar, is the frame's own box.
    let area = child.allocation();
    let (x, y, width, height) = (
        f64::from(area.x()),
        f64::from(area.y()),
        f64::from(area.width()),
        f64::from(area.height()),
    );
    let reach = CORNER_REACH.min(width / 2.0).min(height / 2.0);
    let corners = [
        (x, y),
        (x + width - reach, y),
        (x, y + height - reach),
        (x + width - reach, y + height - reach),
    ];
    // Most redraws, such as the canvas's, touch no corner.
    let Ok((left, top, right, bottom)) = cr.clip_extents() else {
        return;
    };
    let touched = corners
        .into_iter()
        .filter(|&(cx, cy)| cx < right && cx + reach > left && cy < bottom && cy + reach > top);
    let mut styles = None;
    for (cx, cy) in touched {
        let (shape, shadow) = styles.get_or_insert_with(|| {
            (
                decoration_style(window, shape),
                decoration_style(window, shadow),
            )
        });
        if cr.save().is_err() {
            return;
        }
        cr.rectangle(cx, cy, reach, reach);
        cr.clip();
        cr.push_group();
        gtk::render_background(shape, cr, x, y, width, height);
        if let Ok(mask) = cr.pop_group() {
            cr.set_operator(gtk::cairo::Operator::DestIn);
            let _ = cr.mask(&mask);
            cr.set_operator(gtk::cairo::Operator::Over);
        }
        // The shadow and outline lie outside the shape, so within the content they fill only
        // the cut corner.
        gtk::render_background(shadow, cr, x, y, width, height);
        let _ = cr.restore();
    }
}

/// A style for the window's `decoration` node, as the theme styles it for the window's classes
/// and state, with `provider`'s rules over it.
#[cfg(target_os = "linux")]
fn decoration_style(
    window: &gtk::ApplicationWindow,
    provider: &gtk::CssProvider,
) -> gtk::StyleContext {
    use gtk::prelude::{StaticType, StyleContextExt, WidgetExt};

    // The window's classes now: its widget path keeps those it had when first asked for, such as
    // `maximized` after the window is restored.
    let path = gtk::WidgetPath::new();
    let node = path.append_type(gtk::ApplicationWindow::static_type());
    path.iter_set_object_name(node, Some("window"));
    path.iter_set_state(node, window.state_flags());
    for class in window.style_context().list_classes() {
        path.iter_add_class(node, &class);
    }
    let decoration = path.append_type(gtk::Widget::static_type());
    path.iter_set_object_name(decoration, Some("decoration"));
    let style = gtk::StyleContext::new();
    style.set_path(&path);
    if let Some(screen) = WidgetExt::screen(window) {
        style.set_screen(&screen);
    }
    style.set_scale(window.scale_factor());
    style.set_state(window.state_flags());
    style.add_provider(provider, gtk::STYLE_PROVIDER_PRIORITY_USER + 1);
    style
}

/// Swaps the window's title bar for an empty one, or back to GTK's, keeping its size.
#[cfg(target_os = "linux")]
pub fn apply(window: &gtk::ApplicationWindow, compact: bool) {
    use gtk::prelude::{GtkWindowExt, StyleContextExt, WidgetExt};

    let style = window.style_context();
    if compact {
        style.add_class(COMPACT_CLASS);
    } else {
        style.remove_class(COMPACT_CLASS);
    }
    if window.titlebar().is_some() == compact {
        return;
    }
    let shown = window.is_visible();
    let maximized = window.is_maximized();
    let (width, height) = window.size();
    // GTK would unrealize and map the window itself, warning about it; hiding first keeps the
    // swap out of sight.
    if shown {
        window.hide();
    }
    if window.is_realized() {
        window.unrealize();
    }
    if compact {
        // A hidden title bar keeps the client-side frame and takes no room; a shown one, even
        // empty, gets the theme's title bar height. tao shows windows with `show_all`, which
        // would show it too.
        let bar = gtk::Box::new(gtk::Orientation::Horizontal, 0);
        bar.set_no_show_all(true);
        window.set_titlebar(Some(&bar));
    } else {
        window.set_titlebar(None::<&gtk::Widget>);
    }
    if shown {
        if maximized {
            window.show();
            window.maximize();
        } else {
            window.resize(width, height);
            window.show();
        }
    }
}

/// GTK's `gtk-decoration-layout`, such as `appmenu:minimize,maximize,close`: which window buttons
/// the system shows and on which side, which GTK apps' own title bars follow. An empty layout
/// shows none; `None` when GTK has no setting.
#[cfg(target_os = "linux")]
pub struct ButtonLayout(Mutex<Option<String>>);

/// Keeps the button layout and sends `window-button-layout` to the page when it changes.
#[cfg(target_os = "linux")]
pub fn watch_button_layout<R: tauri::Runtime>(app: &tauri::AppHandle<R>) {
    use gtk::prelude::GtkSettingsExt;
    use tauri::{Emitter, Manager};

    let Some(settings) = gtk::Settings::default() else {
        return;
    };
    let layout = |settings: &gtk::Settings| {
        settings
            .gtk_decoration_layout()
            .map(|layout| layout.to_string())
    };
    app.manage(ButtonLayout(Mutex::new(layout(&settings))));
    let handle = app.clone();
    settings.connect_gtk_decoration_layout_notify(move |settings| {
        let value = layout(settings);
        if let Ok(mut current) = handle.state::<ButtonLayout>().0.lock() {
            current.clone_from(&value);
        }
        let _ = handle.emit("window-button-layout", value);
    });
}

/// The window button layout, where the system has one.
#[tauri::command]
pub fn window_button_layout<R: tauri::Runtime>(app: tauri::AppHandle<R>) -> Option<String> {
    #[cfg(target_os = "linux")]
    {
        use tauri::Manager;

        let state = app.try_state::<ButtonLayout>()?;
        let layout = state.0.lock().ok()?;
        layout.clone()
    }
    #[cfg(not(target_os = "linux"))]
    {
        let _ = app;
        None
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn keeps_the_choice_for_the_next_launch() {
        let temp = tempfile::tempdir().unwrap();
        let directory = temp.path().join("data");
        assert!(remembered_compact(&directory));
        remember_compact(&directory, false).unwrap();
        assert!(!remembered_compact(&directory));
        remember_compact(&directory, true).unwrap();
        assert!(remembered_compact(&directory));
        // Turning it on twice is not an error.
        remember_compact(&directory, true).unwrap();
    }
}
