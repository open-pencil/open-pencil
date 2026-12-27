//! The compact frame's corners. GTK draws the frame's shadow around the window, rounded as the
//! theme says, and then the page paints its whole rectangle over the corners; so once the page has
//! painted, its corners are cut to the theme's shape and the shadow is drawn again where they were.
//! A maximized or tiled window gets the theme's square corners, and the shape and shadow follow the
//! theme and the window's focus as GTK's own title bars do.
//!
//! GTK3 themes such as Adwaita and Yaru round only a window's top corners, while GNOME's own apps,
//! built on libadwaita, round all four; the compact frame rounds its bottom corners as its top ones,
//! so it sits among them.

use super::{style, COMPACT_CLASS};

/// The theme's window shape, filled, for the mask that cuts the page's corners.
const SHAPE_CSS: &str = "decoration { background-color: black; background-image: none; \
    box-shadow: none; border-color: transparent; }";

/// The theme's window shadow and outline without its background, which would cover the page.
const SHADOW_CSS: &str = "decoration { background-color: transparent; background-image: none; }";

/// A window the theme rounds: not maximized, fullscreen, or tiled, which keep square corners.
const FLOATING: &str = ":not(.maximized):not(.fullscreen):not(.tiled):not(.tiled-top)\
    :not(.tiled-right):not(.tiled-bottom):not(.tiled-left)";

/// How far into the window from each corner its shape is cut, in pixels: past any theme's window
/// radius (Orchis's is 18), so each corner is redrawn on its own instead of the whole window.
const CORNER_REACH: f64 = 48.0;

/// Rounds the frame's bottom corners, and cuts the page's corners after each time the window draws.
pub fn install<R: tauri::Runtime>(window: &tauri::WebviewWindow<R>) -> tauri::Result<()> {
    use gtk::glib::{self, clone, closure_local, ObjectExt};
    use gtk::prelude::GtkWindowExt;

    let gtk_window = window.gtk_window()?;
    let bottom = gtk::CssProvider::new();
    if let Some(screen) = GtkWindowExt::screen(&gtk_window) {
        gtk::StyleContext::add_provider_for_screen(
            &screen,
            &bottom,
            gtk::STYLE_PROVIDER_PRIORITY_APPLICATION,
        );
    }
    round_bottom(&bottom);
    if let Some(settings) = gtk::Settings::default() {
        settings.connect_notify_local(
            Some("gtk-theme-name"),
            clone!(@strong bottom => move |_, _| round_bottom(&bottom)),
        );
    }
    let shape = provider(SHAPE_CSS);
    let shadow = provider(SHADOW_CSS);
    gtk_window.connect_closure(
        "draw",
        true,
        closure_local!(
            move |window: gtk::ApplicationWindow, cr: gtk::cairo::Context| -> bool {
                draw(&window, &cr, &shape, &shadow);
                false
            }
        ),
    );
    Ok(())
}

/// Gives the compact frame's bottom corners the theme's top radius while the window floats.
fn round_bottom(provider: &gtk::CssProvider) {
    use gtk::prelude::CssProviderExt;

    let radius = top_radius();
    let css = format!(
        "window.{COMPACT_CLASS}{FLOATING} decoration {{ \
         border-bottom-left-radius: {radius}px; border-bottom-right-radius: {radius}px; }}"
    );
    if let Err(error) = provider.load_from_data(css.as_bytes()) {
        eprintln!("[frame] the window corner style did not load: {error}");
    }
}

/// The radius the theme gives a floating window's top corners; GTK reads `border-radius` as the
/// top left one.
fn top_radius() -> i32 {
    use gtk::prelude::{StaticType, StyleContextExt};

    let nodes = [
        style::Node::new(
            gtk::ApplicationWindow::static_type(),
            "window",
            &["background", "csd"],
        ),
        style::Node::new(gtk::Widget::static_type(), "decoration", &[]),
    ];
    style::chain(&nodes, 1)
        .style_property_for_state("border-radius", gtk::StateFlags::NORMAL)
        .get::<i32>()
        .unwrap_or(0)
}

fn provider(css: &str) -> gtk::CssProvider {
    use gtk::prelude::CssProviderExt;

    let provider = gtk::CssProvider::new();
    if let Err(error) = provider.load_from_data(css.as_bytes()) {
        eprintln!("[frame] the window corner style did not load: {error}");
    }
    provider
}

fn draw(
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
    // Most redraws, such as the canvas's, touch no corner.
    let Ok((left, top, right, bottom)) = cr.clip_extents() else {
        return;
    };
    let touched = [
        (x, y),
        (x + width - reach, y),
        (x, y + height - reach),
        (x + width - reach, y + height - reach),
    ]
    .into_iter()
    .filter(|&(cx, cy)| cx < right && cx + reach > left && cy < bottom && cy + reach > top);
    let mut styles = None;
    for (cx, cy) in touched {
        let (shape, shadow) = styles.get_or_insert_with(|| {
            let decoration = |provider| {
                let style = style::decoration(window);
                style.add_provider(provider, gtk::STYLE_PROVIDER_PRIORITY_USER + 1);
                style
            };
            (decoration(shape), decoration(shadow))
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
