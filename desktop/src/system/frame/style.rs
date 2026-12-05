//! GTK styles for nodes no widget of ours has: the window's `decoration`, and the title bar and
//! buttons GTK would draw itself. Each is built as GTK builds a widget's: a path of CSS nodes from
//! the window down, each node's style the parent of the next, so inherited values such as colour
//! come down from the window.

use gtk::prelude::StaticType;

/// One CSS node: its widget type, name, classes, and state.
pub struct Node<'a> {
    pub kind: gtk::glib::Type,
    pub name: &'a str,
    pub classes: Vec<&'a str>,
    pub state: gtk::StateFlags,
}

impl<'a> Node<'a> {
    pub fn new(kind: gtk::glib::Type, name: &'a str, classes: &[&'a str]) -> Self {
        Self {
            kind,
            name,
            classes: classes.to_vec(),
            state: gtk::StateFlags::NORMAL,
        }
    }

    pub fn state(self, state: gtk::StateFlags) -> Self {
        Self { state, ..self }
    }
}

/// The style of the last of `nodes`, at `scale` device pixels per CSS pixel.
pub fn chain(nodes: &[Node<'_>], scale: i32) -> gtk::StyleContext {
    use gtk::prelude::StyleContextExt;

    let path = gtk::WidgetPath::new();
    let screen = gtk::gdk::Screen::default();
    let mut parent: Option<gtk::StyleContext> = None;
    for node in nodes {
        let position = path.append_type(node.kind);
        path.iter_set_object_name(position, Some(node.name));
        for class in &node.classes {
            path.iter_add_class(position, class);
        }
        path.iter_set_state(position, node.state);
        let style = gtk::StyleContext::new();
        style.set_path(&path);
        style.set_parent(parent.as_ref());
        if let Some(screen) = &screen {
            style.set_screen(screen);
        }
        style.set_scale(scale);
        style.set_state(node.state);
        parent = Some(style);
    }
    parent.unwrap_or_default()
}

/// `window.csd > headerbar.titlebar.default-decoration`: the compact title bar GTK draws for a
/// window without a header bar of its own; the window is in the background in the backdrop state.
pub fn title_bar(state: gtk::StateFlags, maximized: bool) -> [Node<'static>; 2] {
    let backdrop = state & gtk::StateFlags::BACKDROP;
    let window: &[&str] = if maximized {
        &["background", "csd", "maximized"]
    } else {
        &["background", "csd"]
    };
    [
        Node::new(gtk::ApplicationWindow::static_type(), "window", window).state(backdrop),
        Node::new(
            gtk::HeaderBar::static_type(),
            "headerbar",
            &["titlebar", "default-decoration"],
        )
        .state(backdrop),
    ]
}

/// The title bar's `button.titlebutton.<kind>` in `state`, then its glyph.
pub fn title_button<'a>(kind: &'a str, state: gtk::StateFlags, maximized: bool) -> [Node<'a>; 4] {
    let [window, header] = title_bar(state, maximized);
    [
        window,
        header,
        Node::new(gtk::Button::static_type(), "button", &["titlebutton", kind]).state(state),
        Node::new(gtk::Image::static_type(), "image", &[]).state(state),
    ]
}

/// The window's `decoration` as the theme styles it for the window's classes and state now: the
/// window's own widget path keeps the classes it had when first asked for, such as `maximized`
/// after the window is restored.
pub fn decoration(window: &gtk::ApplicationWindow) -> gtk::StyleContext {
    use gtk::prelude::{StyleContextExt, WidgetExt};

    let classes = window.style_context().list_classes();
    let classes: Vec<&str> = classes.iter().map(gtk::glib::GString::as_str).collect();
    let nodes = [
        Node::new(gtk::ApplicationWindow::static_type(), "window", &classes)
            .state(window.state_flags()),
        Node::new(gtk::Widget::static_type(), "decoration", &[]).state(window.state_flags()),
    ];
    chain(&nodes, window.scale_factor())
}
