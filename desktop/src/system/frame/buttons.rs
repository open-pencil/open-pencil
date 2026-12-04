//! The window buttons as the GTK theme draws them, for the compact title bar's own buttons
//! (`src/components/shell/WindowControls.vue`). As Chrome does on Linux, GTK paints the title
//! buttons in each state and the page shows the pictures, so the buttons are the theme's: Adwaita's
//! circles, Breeze's bare glyphs, or any other theme's. They are the buttons of the compact title
//! bar GTK draws for a window without a header bar of its own (`.default-decoration`), with that
//! bar's spacing and edge padding, which suits the tab bar's height.
//!
//! GTK draws only on its main thread, so the pictures are painted there when the window opens and
//! again when the theme, icon theme, or display scale changes, and kept for the page to ask for.

use super::style;
use crate::system::announced::Announced;

/// One button's pictures, as PNG files, in the states the theme styles.
#[derive(Clone, serde::Serialize)]
pub struct ButtonPictures {
    normal: Vec<u8>,
    hover: Vec<u8>,
    pressed: Vec<u8>,
    backdrop: Vec<u8>,
}

/// The theme's window buttons: their size and spacing in CSS pixels, and their pictures.
#[derive(Clone, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ButtonTheme {
    width: i32,
    height: i32,
    /// Room between neighbouring buttons: the header bar's spacing and the buttons' margins.
    gap: i32,
    /// Room between the buttons and the window's left and right edges: the header bar's padding.
    inset_left: i32,
    inset_right: i32,
    minimize: ButtonPictures,
    maximize: ButtonPictures,
    restore: ButtonPictures,
    close: ButtonPictures,
}

/// The theme's window buttons, where they have been painted.
#[tauri::command]
pub fn window_button_theme<R: tauri::Runtime>(app: tauri::AppHandle<R>) -> Option<ButtonTheme> {
    use tauri::Manager;

    app.try_state::<Announced<ButtonTheme>>()?.get()
}

/// The glyph size GTK's title buttons use.
const ICON_SIZE: i32 = 16;

/// `GtkHeaderBar`'s default spacing between its children, which is a property, not the theme's.
const HEADER_BAR_SPACING: i32 = 6;

/// GTK settings whose change repaints the buttons.
const THEME_SETTINGS: [&str; 3] = [
    "gtk-theme-name",
    "gtk-icon-theme-name",
    "gtk-application-prefer-dark-theme",
];

/// Paints the buttons for `window` now and whenever the theme or the window's scale changes,
/// announcing each new set as `window-button-theme`.
pub fn watch<R: tauri::Runtime>(app: &tauri::AppHandle<R>, window: &gtk::ApplicationWindow) {
    use gtk::glib::{self, clone};
    use gtk::prelude::{ObjectExt, WidgetExt};
    use tauri::Manager;

    app.manage(Announced::<ButtonTheme>::default());
    let repaint = {
        let app = app.clone();
        move |window: &gtk::ApplicationWindow| {
            app.state::<Announced<ButtonTheme>>().announce(
                &app,
                "window-button-theme",
                paint(window.scale_factor()),
            );
        }
    };
    repaint(window);
    window.connect_scale_factor_notify(clone!(@strong repaint => move |window| repaint(window)));
    let Some(settings) = gtk::Settings::default() else {
        return;
    };
    for property in THEME_SETTINGS {
        settings.connect_notify_local(
            Some(property),
            clone!(@weak window, @strong repaint => move |_, _| repaint(&window)),
        );
    }
}

/// The four buttons at `scale` device pixels per CSS pixel, or `None` where the theme or icon
/// theme cannot draw them.
fn paint(scale: i32) -> Option<ButtonTheme> {
    use gtk::prelude::StyleContextExt;

    let normal = gtk::StateFlags::NORMAL;
    let button = button_style("close", normal, false, scale);
    let (width, height) = button_size(&button);
    let margin = button.margin(normal);
    let padding = style::chain(&style::title_bar(normal, false), scale).padding(normal);
    let pictures = |kind: &str, icon: &str, maximized: bool| -> Option<ButtonPictures> {
        let picture = |state| draw(kind, icon, state, maximized, (width, height), scale);
        Some(ButtonPictures {
            normal: picture(gtk::StateFlags::NORMAL)?,
            hover: picture(gtk::StateFlags::PRELIGHT)?,
            pressed: picture(gtk::StateFlags::PRELIGHT | gtk::StateFlags::ACTIVE)?,
            backdrop: picture(gtk::StateFlags::BACKDROP)?,
        })
    };
    Some(ButtonTheme {
        width,
        height,
        gap: HEADER_BAR_SPACING + across(&margin),
        inset_left: i32::from(padding.left),
        inset_right: i32::from(padding.right),
        minimize: pictures("minimize", "window-minimize-symbolic", false)?,
        maximize: pictures("maximize", "window-maximize-symbolic", false)?,
        restore: pictures("maximize", "window-restore-symbolic", true)?,
        close: pictures("close", "window-close-symbolic", false)?,
    })
}

/// A title button's size: its glyph or the theme's minimum, whichever is larger, with its padding
/// and border.
fn button_size(style: &gtk::StyleContext) -> (i32, i32) {
    use gtk::prelude::StyleContextExt;

    let state = gtk::StateFlags::NORMAL;
    let minimum = |property| {
        style
            .style_property_for_state(property, state)
            .get::<i32>()
            .unwrap_or(0)
            .max(ICON_SIZE)
    };
    let (padding, border) = (style.padding(state), style.border(state));
    (
        minimum("min-width") + across(&padding) + across(&border),
        minimum("min-height") + down(&padding) + down(&border),
    )
}

/// A border's left and right widths together.
fn across(border: &gtk::Border) -> i32 {
    i32::from(border.left) + i32::from(border.right)
}

/// A border's top and bottom widths together.
fn down(border: &gtk::Border) -> i32 {
    i32::from(border.top) + i32::from(border.bottom)
}

/// One button in one state as a PNG file.
fn draw(
    kind: &str,
    icon: &str,
    state: gtk::StateFlags,
    maximized: bool,
    (width, height): (i32, i32),
    scale: i32,
) -> Option<Vec<u8>> {
    use gtk::gdk::prelude::GdkContextExt;
    use gtk::prelude::IconThemeExt;

    let button = button_style(kind, state, maximized, scale);
    let surface =
        gtk::cairo::ImageSurface::create(gtk::cairo::Format::ARgb32, width * scale, height * scale)
            .ok()?;
    surface.set_device_scale(f64::from(scale), f64::from(scale));
    {
        let cr = gtk::cairo::Context::new(&surface).ok()?;
        let (w, h) = (f64::from(width), f64::from(height));
        gtk::render_background(&button, &cr, 0.0, 0.0, w, h);
        gtk::render_frame(&button, &cr, 0.0, 0.0, w, h);
        // The glyph in the theme's colour for the button's state, at the display's resolution.
        let glyph_style = style::chain(&style::title_button(kind, state, maximized), scale);
        let (glyph, _) = gtk::IconTheme::default()?
            .lookup_icon_for_scale(icon, ICON_SIZE, scale, gtk::IconLookupFlags::FORCE_SYMBOLIC)?
            .load_symbolic_for_context(&glyph_style)
            .ok()?;
        let inverse = 1.0 / f64::from(scale);
        cr.save().ok()?;
        cr.scale(inverse, inverse);
        cr.set_source_pixbuf(
            &glyph,
            f64::from((width * scale - glyph.width()) / 2),
            f64::from((height * scale - glyph.height()) / 2),
        );
        cr.paint().ok()?;
        cr.restore().ok()?;
    }
    gtk::gdk::pixbuf_get_from_surface(&surface, 0, 0, width * scale, height * scale)?
        .save_to_bufferv("png", &[])
        .ok()
}

/// A title button of `kind` in `state`, without its glyph.
fn button_style(
    kind: &str,
    state: gtk::StateFlags,
    maximized: bool,
    scale: i32,
) -> gtk::StyleContext {
    let [window, header, button, _] = style::title_button(kind, state, maximized);
    style::chain(&[window, header, button], scale)
}
