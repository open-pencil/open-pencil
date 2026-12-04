//! The editor window's frame on Linux. In the compact title bar the tab bar is the title bar
//! (`src/app/shell/title-bar`), and GTK still draws the window around it: its title bar is
//! replaced by an empty widget, so GTK keeps the theme's client-side frame, with its shadow,
//! rounded corners, resize edges, and focus state, while the page fills the window. Turning
//! decorations off instead leaves a bare rectangle that no theme draws.
//!
//! GTK swaps a title bar only on a window that is not realized, so the choice is kept in the app's
//! data folder and applied before the window first shows; a swap later hides the window briefly.

#[cfg(target_os = "linux")]
mod announced;
#[cfg(target_os = "linux")]
pub mod buttons;
#[cfg(target_os = "linux")]
pub mod corners;
#[cfg(target_os = "linux")]
pub mod layout;
#[cfg(target_os = "linux")]
mod style;

use std::path::Path;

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

/// The window's style class in the compact frame, which its corners are drawn for (`corners`).
#[cfg(target_os = "linux")]
const COMPACT_CLASS: &str = "openpencil-compact";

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
