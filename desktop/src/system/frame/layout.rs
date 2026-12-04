//! GTK's `gtk-decoration-layout`, such as `appmenu:minimize,maximize,close`: which window buttons
//! the system shows and on which side, which GTK apps' own title bars follow and so does the tab
//! bar (`src/app/shell/title-bar/layout.ts`). An empty layout shows none; there is none when GTK
//! has no setting.

use crate::system::announced::Announced;

/// The layout the page reads and is told of, as `window-button-layout`.
#[derive(Clone, serde::Serialize)]
#[serde(transparent)]
pub struct ButtonLayout(String);

/// Keeps the layout and announces each change of it.
pub fn watch<R: tauri::Runtime>(app: &tauri::AppHandle<R>) {
    use gtk::prelude::GtkSettingsExt;
    use tauri::Manager;

    let Some(settings) = gtk::Settings::default() else {
        return;
    };
    let layout = |settings: &gtk::Settings| {
        settings
            .gtk_decoration_layout()
            .map(|layout| ButtonLayout(layout.into()))
    };
    app.manage(Announced::<ButtonLayout>::default());
    let announce = {
        let app = app.clone();
        move |settings: &gtk::Settings| {
            app.state::<Announced<ButtonLayout>>().announce(
                &app,
                "window-button-layout",
                layout(settings),
            );
        }
    };
    announce(&settings);
    settings.connect_gtk_decoration_layout_notify(announce);
}

/// The window button layout, where the system has one.
#[tauri::command]
pub fn window_button_layout<R: tauri::Runtime>(app: tauri::AppHandle<R>) -> Option<ButtonLayout> {
    use tauri::Manager;

    app.try_state::<Announced<ButtonLayout>>()?.get()
}
