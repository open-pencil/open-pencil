//! The window buttons as the GTK theme draws them, for the compact title bar's own buttons
//! (`src/components/shell/WindowControls.vue`). As Chrome does on Linux, GTK paints the title
//! buttons in each state and the page shows the pictures, so the buttons are the theme's: Adwaita's
//! circles, Breeze's bare glyphs, or any other theme's. They are the buttons of the compact title
//! bar GTK draws for a window without a header bar of its own (`.default-decoration`), with that
//! bar's spacing and edge padding, which suits the tab bar's height.
//!
//! GTK draws only on its main thread, so the pictures are painted there when the window opens and
//! again when the theme, icon theme, or display scale changes, and kept for the page to ask for.

use serde::Serialize;
use std::sync::Mutex;

/// One button's pictures, as PNG files, in the states the theme styles.
#[derive(Clone, Serialize)]
pub struct ButtonPictures {
    normal: Vec<u8>,
    hover: Vec<u8>,
    pressed: Vec<u8>,
    backdrop: Vec<u8>,
}

/// The theme's window buttons: their size and spacing in CSS pixels, and their pictures.
#[derive(Clone, Serialize)]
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

/// The pictures for the page, once painted.
#[derive(Default)]
pub struct ButtonThemeState(Mutex<Option<ButtonTheme>>);

/// The theme's window buttons, where they have been painted.
#[tauri::command]
pub fn window_button_theme<R: tauri::Runtime>(app: tauri::AppHandle<R>) -> Option<ButtonTheme> {
    use tauri::Manager;

    let state = app.try_state::<ButtonThemeState>()?;
    let theme = state.0.lock().ok()?;
    theme.clone()
}

/// The glyph size GTK's title buttons use.
const ICON_SIZE: i32 = 16;

/// `GtkHeaderBar`'s default spacing between its children, which is a property, not the theme's.
const HEADER_BAR_SPACING: i32 = 6;

/// Paints the buttons for `window` now and whenever the theme or the window's scale changes,
/// sending `window-button-theme` to the page with each new set.
pub fn watch<R: tauri::Runtime>(app: &tauri::AppHandle<R>, window: &gtk::ApplicationWindow) {
    use gtk::prelude::{ObjectExt, WidgetExt};
    use tauri::Manager;

    app.manage(ButtonThemeState::default());
    let repaint = {
        let app = app.clone();
        move |window: &gtk::ApplicationWindow| {
            use tauri::Emitter;

            let theme = paint(window.scale_factor());
            if let Ok(mut current) = app.state::<ButtonThemeState>().0.lock() {
                current.clone_from(&theme);
            }
            let _ = app.emit("window-button-theme", theme);
        }
    };
    repaint(window);
    let on_scale = repaint.clone();
    window.connect_scale_factor_notify(move |window| on_scale(window));
    if let Some(settings) = gtk::Settings::default() {
        for property in [
            "gtk-theme-name",
            "gtk-icon-theme-name",
            "gtk-application-prefer-dark-theme",
        ] {
            let window = window.downgrade();
            let repaint = repaint.clone();
            settings.connect_notify_local(Some(property), move |_, _| {
                if let Some(window) = window.upgrade() {
                    repaint(&window);
                }
            });
        }
    }
}

/// The four buttons at `scale` device pixels per CSS pixel, or `None` where the theme or icon
/// theme cannot draw them.
fn paint(scale: i32) -> Option<ButtonTheme> {
    use gtk::prelude::StyleContextExt;

    let normal = button_style("close", gtk::StateFlags::NORMAL, false, scale);
    let (width, height) = button_size(&normal);
    let margin = normal.margin(gtk::StateFlags::NORMAL);
    let header = header_style(scale);
    let padding = header.padding(gtk::StateFlags::NORMAL);
    let pictures = |kind: &str, icon: &str, maximized: bool| -> Option<ButtonPictures> {
        let picture = |state| draw(kind, icon, state, maximized, width, height, scale);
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
        gap: HEADER_BAR_SPACING + i32::from(margin.left) + i32::from(margin.right),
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
    };
    let padding = style.padding(state);
    let border = style.border(state);
    let across = |minimum: i32, start: i16, end: i16, border_start: i16, border_end: i16| {
        minimum.max(ICON_SIZE)
            + i32::from(start)
            + i32::from(end)
            + i32::from(border_start)
            + i32::from(border_end)
    };
    (
        across(
            minimum("min-width"),
            padding.left,
            padding.right,
            border.left,
            border.right,
        ),
        across(
            minimum("min-height"),
            padding.top,
            padding.bottom,
            border.top,
            border.bottom,
        ),
    )
}

/// One button in one state as a PNG file.
fn draw(
    kind: &str,
    icon: &str,
    state: gtk::StateFlags,
    maximized: bool,
    width: i32,
    height: i32,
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
        let glyph = gtk::IconTheme::default()?
            .lookup_icon_for_scale(icon, ICON_SIZE, scale, gtk::IconLookupFlags::FORCE_SYMBOLIC)?
            .load_symbolic_for_context(&image_style(kind, state, maximized, scale))
            .ok()?
            .0;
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

/// One node of GTK's compact title bar: its widget type, CSS name, classes, and state.
type Node<'a> = (gtk::glib::Type, &'a str, &'a [&'a str], gtk::StateFlags);

/// `window.csd > headerbar.titlebar.default-decoration`: the compact title bar GTK draws for a
/// window without a header bar of its own; the window is in the background in the backdrop state.
fn title_bar(state: gtk::StateFlags, maximized: bool) -> [Node<'static>; 2] {
    use gtk::prelude::StaticType;

    let backdrop = state & gtk::StateFlags::BACKDROP;
    let window: &'static [&'static str] = if maximized {
        &["background", "csd", "maximized"]
    } else {
        &["background", "csd"]
    };
    [
        (
            gtk::ApplicationWindow::static_type(),
            "window",
            window,
            backdrop,
        ),
        (
            gtk::HeaderBar::static_type(),
            "headerbar",
            &["titlebar", "default-decoration"],
            backdrop,
        ),
    ]
}

/// The compact title bar itself, for its padding.
fn header_style(scale: i32) -> gtk::StyleContext {
    chain(&title_bar(gtk::StateFlags::NORMAL, false), scale)
}

/// A `button.titlebutton.<kind>` in the compact title bar, styled for `state`.
fn button_style(
    kind: &str,
    state: gtk::StateFlags,
    maximized: bool,
    scale: i32,
) -> gtk::StyleContext {
    use gtk::prelude::StaticType;

    let [window, header] = title_bar(state, maximized);
    let classes = ["titlebutton", kind];
    let button = (gtk::Button::static_type(), "button", &classes[..], state);
    chain(&[window, header, button], scale)
}

/// The glyph inside a title button of `kind`, whose colour comes from the button.
fn image_style(
    kind: &str,
    state: gtk::StateFlags,
    maximized: bool,
    scale: i32,
) -> gtk::StyleContext {
    use gtk::prelude::StaticType;

    let [window, header] = title_bar(state, maximized);
    let classes = ["titlebutton", kind];
    let button = (gtk::Button::static_type(), "button", &classes[..], state);
    let image = (gtk::Image::static_type(), "image", &[][..], state);
    chain(&[window, header, button, image], scale)
}

/// A style for the last of `nodes`, each node's style the parent of the next, as a widget's is:
/// colours and other inherited values come down from the window as they would in GTK's own title
/// bar.
fn chain(nodes: &[Node<'_>], scale: i32) -> gtk::StyleContext {
    use gtk::prelude::StyleContextExt;

    let path = gtk::WidgetPath::new();
    let screen = gtk::gdk::Screen::default();
    let mut parent: Option<gtk::StyleContext> = None;
    for &(type_, name, classes, state) in nodes {
        let node = path.append_type(type_);
        path.iter_set_object_name(node, Some(name));
        for class in classes {
            path.iter_add_class(node, class);
        }
        path.iter_set_state(node, state);
        let style = gtk::StyleContext::new();
        style.set_path(&path);
        style.set_parent(parent.as_ref());
        if let Some(screen) = &screen {
            style.set_screen(screen);
        }
        style.set_scale(scale);
        style.set_state(state);
        parent = Some(style);
    }
    parent.unwrap_or_default()
}
