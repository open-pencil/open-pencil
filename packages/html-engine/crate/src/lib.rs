//! Lays an HTML document out with Blitz (Stylo + Taffy + Parley) and captures, for every
//! node, its border box, computed styles, inline fragments, and text lines. Sub-resources are
//! fetched by the host: Blitz's requests queue up, the host answers them, and the document is
//! pumped until nothing is pending.

mod references;
mod states;
mod values;

use std::cell::RefCell;
use std::collections::HashMap;
use std::sync::{Arc, Mutex};

use blitz_dom::node::{Affinity, SpecialElementData, TextLayout};
use blitz_dom::{BaseDocument, DocumentConfig, LocalName, Node, QualName, StyleThreading, ns};
use blitz_html::HtmlDocument;
use blitz_traits::net::{Bytes, NetHandler, NetProvider, Request};
use blitz_traits::node_id::NodeId;
use blitz_traits::shell::{ColorScheme, Viewport};
use cssparser::{ParseError, Parser, ToCss, Token, serialize_string};
use parley::fontique::{Blob, FontInfoOverride, GenericFamily};
use parley::{FontContext, PositionedLayoutItem};
use serde_json::{Map, Value, json};
use style::computed_values::border_collapse::T as BorderCollapse;
use style::computed_values::white_space_collapse::T as WhiteSpaceCollapse;
use style::properties::{ComputedValues, LonghandId, PropertyDeclarationId};
use style::selector_parser::PseudoElement;
use style::servo_arc::Arc as ServoArc;
use style::stylesheets::{CssRule, Stylesheet};
use style::values::computed::Length;
use style::values::generics::font::LineHeight;
use style::values::generics::svg::SVGPaintKind;
use style::values::generics::transform::{ToMatrix as _, Translate};
use style::values::specified::box_::DisplayInside;
use url::{Position, Url};

use references::{Root, Scope};

/// Computed properties the importer reads. Everything else is left out to keep captures small.
/// Those in `default_styles` are reported only when they differ from their initial value; the
/// rest, such as `display`, `color`, sizes, and font properties, are always reported, since
/// their initial values depend on the element or are inherited.
const PROPERTIES: &[&str] = &[
    "display",
    "position",
    "visibility",
    "opacity",
    "z-index",
    "float",
    "overflow-x",
    "overflow-y",
    "box-sizing",
    "width",
    "height",
    "min-width",
    "max-width",
    "min-height",
    "max-height",
    "padding-top",
    "padding-right",
    "padding-bottom",
    "padding-left",
    "margin-top",
    "margin-right",
    "margin-bottom",
    "margin-left",
    "top",
    "right",
    "bottom",
    "left",
    "flex-direction",
    "flex-wrap",
    "flex-grow",
    "flex-shrink",
    "flex-basis",
    "justify-content",
    "justify-items",
    "justify-self",
    "align-items",
    "align-self",
    "align-content",
    "row-gap",
    "column-gap",
    "grid-template-columns",
    "grid-template-rows",
    "grid-column-start",
    "grid-column-end",
    "grid-row-start",
    "grid-row-end",
    "background-color",
    "background-image",
    "background-size",
    "background-position",
    "background-repeat",
    "background-clip",
    "background-origin",
    "mask-image",
    "mask-size",
    "mask-position",
    "mask-origin",
    "mask-clip",
    "mask-repeat",
    "isolation",
    "border-top-width",
    "border-right-width",
    "border-bottom-width",
    "border-left-width",
    "border-top-style",
    "border-right-style",
    "border-bottom-style",
    "border-left-style",
    "border-top-color",
    "border-right-color",
    "border-bottom-color",
    "border-left-color",
    "border-top-left-radius",
    "border-top-right-radius",
    "border-bottom-right-radius",
    "border-bottom-left-radius",
    "corner-top-left-shape",
    "corner-top-right-shape",
    "corner-bottom-right-shape",
    "corner-bottom-left-shape",
    "outline-width",
    "outline-style",
    "outline-color",
    "outline-offset",
    "box-shadow",
    "filter",
    "backdrop-filter",
    "mix-blend-mode",
    "clip-path",
    "transform",
    "translate",
    "rotate",
    "scale",
    "transform-origin",
    "transform-style",
    "perspective",
    "perspective-origin",
    "backface-visibility",
    "object-fit",
    "object-position",
    "aspect-ratio",
    "color",
    "font-family",
    "font-size",
    "font-weight",
    "font-style",
    "font-stretch",
    "font-optical-sizing",
    "line-height",
    "letter-spacing",
    "word-spacing",
    "direction",
    "text-align",
    "text-transform",
    "text-decoration-line",
    "text-decoration-style",
    "text-decoration-color",
    "text-decoration-thickness",
    "text-underline-offset",
    "text-shadow",
    "text-indent",
    "white-space",
    "text-wrap-mode",
    "text-wrap-style",
    "text-overflow",
    "vertical-align",
    "list-style-position",
    "list-style-type",
    "content",
    "border-collapse",
    "border-spacing",
    "caption-side",
    "fill",
    "fill-opacity",
    "fill-rule",
    "stroke",
    "stroke-width",
    "stroke-opacity",
    "stroke-linecap",
    "stroke-linejoin",
    "stroke-dasharray",
    "text-anchor",
    "stop-color",
    "stop-opacity",
];

/// Properties reported as their computed values too, where the used values `style` reports lose
/// what the page set: sizes before layout resolves `auto` and percentages to pixels, so the
/// importer tells a fixed size from one that fills or hugs, and a unitless line height, which
/// scales with each run's font size rather than standing for one pixel height.
const COMPUTED_PROPERTIES: &[LonghandId] = &[
    LonghandId::Width,
    LonghandId::Height,
    LonghandId::MinWidth,
    LonghandId::MaxWidth,
    LonghandId::MinHeight,
    LonghandId::MaxHeight,
    LonghandId::FlexBasis,
    LonghandId::LineHeight,
    // `auto` side margins center or end-align a block, which their used lengths don't say.
    LonghandId::MarginLeft,
    LonghandId::MarginRight,
];

// ---------------------------------------------------------------------------------------------
// Network: a queue the host drains

struct Pending {
    url: String,
    handler: Box<dyn NetHandler>,
}

#[derive(Default)]
struct QueueNet {
    queued: Mutex<Vec<Pending>>,
}

/// The waiting requests. A push cannot panic, so a poisoned lock still holds a whole list.
fn queue(queued: &Mutex<Vec<Pending>>) -> std::sync::MutexGuard<'_, Vec<Pending>> {
    queued
        .lock()
        .unwrap_or_else(std::sync::PoisonError::into_inner)
}

impl NetProvider for QueueNet {
    fn fetch(&self, _doc_id: usize, request: Request, handler: Box<dyn NetHandler>) {
        let url = request.url.to_string();
        queue(&self.queued).push(Pending { url, handler });
    }
}

// ---------------------------------------------------------------------------------------------
// State

struct Session {
    doc: BaseDocument,
    net: Arc<QueueNet>,
    /// Requests the host is answering, by id: the URL asked for and who takes the answer.
    in_flight: HashMap<u32, (String, Box<dyn NetHandler>)>,
    next_id: u32,
}

thread_local! {
    static FONTS: RefCell<FontContext> = RefCell::new(empty_font_ctx());
    static SESSION: RefCell<Option<Session>> = const { RefCell::new(None) };
}

fn empty_font_ctx() -> FontContext {
    use parley::fontique::{Collection, CollectionOptions, SourceCache};
    FontContext {
        source_cache: SourceCache::new_shared(),
        collection: Collection::new(CollectionOptions {
            shared: false,
            system_fonts: false,
        }),
    }
}

/// Registers a font file; `alias` registers it under another family name as well, as browsers
/// alias `-apple-system` to the system font.
pub fn font_add(bytes: &[u8], alias: Option<&str>) -> usize {
    let decoded = blitz_dom::decode_font_bytes(bytes).into_owned();
    let blob = Blob::new(Arc::new(decoded) as _);
    FONTS.with_borrow_mut(|ctx| {
        // An override replaces the family name, so the alias is a second registration.
        if let Some(family) = alias {
            let over = FontInfoOverride {
                family_name: Some(family),
                width: None,
                style: None,
                weight: None,
                axes: None,
                unicode_range: None,
            };
            ctx.collection.register_fonts(blob.clone(), Some(over));
        }
        ctx.collection
            .register_fonts(blob, None)
            .iter()
            .map(|(_, faces)| faces.len())
            .sum()
    })
}

/// A font file as TrueType or OpenType: WOFF and WOFF2 decompressed, anything else as it is.
pub fn font_decode(bytes: &[u8]) -> Vec<u8> {
    blitz_dom::decode_font_bytes(bytes).into_owned()
}

/// Maps a generic family (`serif`, `sans-serif`, …) to registered families, in fallback order.
pub fn font_generic(generic: &str, families: &[&str]) -> bool {
    let Some(generic) = GenericFamily::parse(generic) else {
        return false;
    };
    FONTS.with_borrow_mut(|ctx| {
        let ids: Vec<_> = families
            .iter()
            .filter_map(|name| ctx.collection.family_id(name))
            .collect();
        let found = !ids.is_empty();
        ctx.collection
            .set_generic_families(generic, ids.into_iter());
        found
    })
}

pub fn fonts_reset() {
    FONTS.with_borrow_mut(|ctx| *ctx = empty_font_ctx());
}

pub fn open(html: &str, base_url: Option<&str>, width: u32, height: u32) {
    // Stylo keeps `:has()` behind a preference, and SVG's `stop-color` and `stop-opacity` and CSS
    // Borders 4's `corner-shape` too.
    style_prefs::set_pref!("layout.css.has-selector.enabled", true);
    style_prefs::set_pref!("layout.css.svg-properties.enabled", true);
    style_prefs::set_pref!("layout.css.corner-shape.enabled", true);
    let net = Arc::new(QueueNet::default());
    let config = DocumentConfig {
        viewport: Some(Viewport::new(width, height, 1.0, ColorScheme::Light)),
        base_url: base_url.map(str::to_owned),
        net_provider: Some(net.clone() as Arc<dyn NetProvider>),
        font_ctx: Some(FONTS.with_borrow(Clone::clone)),
        style_threading: StyleThreading::Sequential,
        ..DocumentConfig::default()
    };
    let mut doc = HtmlDocument::from_html(html, config).into_inner();
    states::force(&mut doc);
    SESSION.set(Some(Session {
        doc,
        net,
        in_flight: HashMap::new(),
        next_id: 0,
    }));
}

/// Gives the root element exactly these attributes, as another mode of a theme styles the page,
/// such as `class="dark"`; the next capture shows the same elements restyled.
pub fn restyle(attributes: &Map<String, Value>) {
    with_session(|s| {
        let Some(root) = s.doc.try_root_element().map(|root| root.id) else {
            return;
        };
        let current: Vec<QualName> = s
            .doc
            .get_node(root)
            .and_then(Node::attrs)
            .map(|attrs| attrs.iter().map(|attr| attr.name.clone()).collect())
            .unwrap_or_default();
        let mut mutator = s.doc.mutate();
        for name in current {
            if !attributes.contains_key(&*name.local) {
                mutator.clear_attribute(root, name);
            }
        }
        for (name, value) in attributes {
            let name = QualName::new(None, ns!(), LocalName::from(name.as_str()));
            mutator.set_attribute(root, name, value.as_str().unwrap_or_default());
        }
        drop(mutator);
        states::force(&mut s.doc);
    });
}

#[expect(
    clippy::expect_used,
    reason = "`HTMLEngine` opens a document before any other export (`src/engine.ts`)"
)]
fn with_session<R>(f: impl FnOnce(&mut Session) -> R) -> R {
    SESSION.with_borrow_mut(|session| f(session.as_mut().expect("no open document")))
}

/// Applies answered resources and returns the requests still waiting for an answer.
pub fn pump() -> Vec<(u32, String)> {
    with_session(|s| {
        s.doc.handle_messages();
        let queued: Vec<Pending> = std::mem::take(&mut *queue(&s.net.queued));
        queued
            .into_iter()
            .map(|p| {
                let id = s.next_id;
                s.next_id += 1;
                s.in_flight.insert(id, (p.url.clone(), p.handler));
                (id, p.url)
            })
            .collect()
    })
}

pub fn provide(id: u32, resolved_url: &str, bytes: Vec<u8>) {
    with_session(|s| {
        if let Some((_, handler)) = s.in_flight.remove(&id) {
            handler.bytes(resolved_url.to_owned(), Bytes::from(bytes));
        }
    });
}

/// Answers a request the host could not fetch. Handlers take no errors, and a stylesheet in
/// `<head>` blocks rendering until it is answered, so it gets empty bytes: an empty stylesheet,
/// font, or image is ignored, as a browser ignores one that failed to load.
pub fn fail(id: u32) {
    with_session(|s| {
        if let Some((url, handler)) = s.in_flight.remove(&id) {
            handler.bytes(url, Bytes::new());
        }
    });
}

// ---------------------------------------------------------------------------------------------
// Capture

fn rect(x: f32, y: f32, w: f32, h: f32) -> Value {
    json!([x, y, w, h])
}

/// A `transform` out of the plane as its functions, which its resolved value multiplies into one
/// `matrix3d`. Left resolved where a length is a `calc()`, which only layout works out.
fn turned_functions(styles: &ComputedValues) -> Option<(String, Value)> {
    let id = LonghandId::Transform;
    let turned = styles
        .get_box()
        .transform
        .0
        .iter()
        .any(|operation| operation.is_3d());
    let functions = styles.computed_value_to_string(PropertyDeclarationId::Longhand(id));
    (turned && !functions.contains("calc(")).then(|| (id.name().to_owned(), functions.into()))
}

/// The computed values of `COMPUTED_PROPERTIES`, such as `auto`, `50%`, `390px`, or `1.5`, and
/// `currentcolor` for an SVG paint that is the element's color, which its resolved value hides.
fn computed(node: &Node) -> Option<Value> {
    let styles = node.primary_styles()?;
    let svg = styles.get_inherited_svg();
    let paints = [("fill", &svg.fill.kind), ("stroke", &svg.stroke.kind)];
    let current = paints
        .into_iter()
        .filter(|(_, kind)| matches!(kind, SVGPaintKind::Color(color) if color.is_currentcolor()))
        .map(|(name, _)| (name.to_owned(), Value::from("currentcolor")));
    let out: Map<String, Value> = COMPUTED_PROPERTIES
        .iter()
        .map(|id| {
            let value = match (id, &styles.get_font().line_height) {
                // Stylo's string is the resolved value, which multiplies a number by the font size.
                (LonghandId::LineHeight, LineHeight::Number(number)) => number.0.to_string(),
                _ => styles.computed_value_to_string(PropertyDeclarationId::Longhand(*id)),
            };
            (id.name().to_owned(), value.into())
        })
        .chain(current)
        .chain(turned_functions(&styles))
        .collect();
    Some(Value::Object(out))
}

/// A `translate` that takes a percentage of the element's box, in pixels.
fn translate_in_pixels(node: &Node) -> Option<String> {
    let styles = node.primary_styles()?;
    let Translate::Translate(x, y, z) = &styles.get_box().translate else {
        return None;
    };
    if !x.has_percentage() && !y.has_percentage() {
        return None;
    }
    let size = node.final_layout().size;
    let x = x.resolve(Length::new(size.width)).px();
    let y = y.resolve(Length::new(size.height)).px();
    Some(format!("{x}px {y}px {}px", z.px()))
}

/// The values `value_of` gives `PROPERTIES`, without those the host knows: a property left at its
/// fixed initial value, and one Stylo does not implement, which it answers with an empty value.
fn style_entries(value_of: impl Fn(&str) -> Option<String>) -> Value {
    let defaults = default_styles();
    let mut out = Map::new();
    for property in PROPERTIES {
        let Some(value) = value_of(property).filter(|value| !value.is_empty()) else {
            continue;
        };
        if defaults.get(*property).is_none_or(|d| *d != value) {
            out.insert((*property).into(), value.into());
        }
    }
    Value::Object(out)
}

fn styles(doc: &BaseDocument, node: &Node, local: &[Url]) -> Value {
    style_entries(|property| {
        let translate = (property == "translate").then(|| translate_in_pixels(node));
        let resolved = || local_urls(doc.resolved_style_value(node.id, property), local);
        Some(translate.flatten().unwrap_or_else(resolved))
    })
}

/// `value` with each `url()` that points into the document itself written as its fragment,
/// `url("#fade")`, as browsers report a local reference such as `fill: url(#fade)`. Stylo
/// resolves it against the document's base URL, which reads as a link to another file.
fn local_urls(value: String, local: &[Url]) -> String {
    if !value.contains("url(") {
        return value;
    }
    let mut out = String::new();
    write_local_urls(&mut Parser::new(&value), local, &mut out);
    out
}

fn write_local_urls(input: &mut Parser<'_>, local: &[Url], out: &mut String) {
    while let Ok(token) = input.next_including_whitespace_and_comments() {
        let token = token.clone();
        let closing = match &token {
            Token::UnquotedUrl(url) => {
                write_url(url, local, out);
                continue;
            }
            Token::Function(name) if name.eq_ignore_ascii_case("url") => {
                let quoted = input.parse_nested_block(|block| {
                    block
                        .expect_string()
                        .map(|url| url.as_ref().to_owned())
                        .map_err(ParseError::<()>::from)
                });
                if let Ok(url) = quoted {
                    write_url(&url, local, out);
                    continue;
                }
                ")"
            }
            Token::Function(_) | Token::ParenthesisBlock => ")",
            Token::SquareBracketBlock => "]",
            Token::CurlyBracketBlock => "}",
            _ => {
                let _ = token.to_css(out);
                continue;
            }
        };
        let _ = token.to_css(out);
        let _ = input.parse_nested_block(|block| {
            write_local_urls(block, local, out);
            Ok::<(), ParseError<()>>(())
        });
        out.push_str(closing);
    }
}

/// `url("…")`, as a fragment when `raw` points into the document, its base being one in `local`.
fn write_url(raw: &str, local: &[Url], out: &mut String) {
    let fragment = Url::parse(raw)
        .ok()
        .filter(|url| {
            let base = &url[..Position::AfterQuery];
            local.iter().any(|own| own[..Position::AfterQuery] == *base)
        })
        .and_then(|url| url.fragment().map(|fragment| format!("#{fragment}")));
    out.push_str("url(");
    let _ = serialize_string(fragment.as_deref().unwrap_or(raw), out);
    out.push(')');
}

/// What Blitz resolves a `url()` in a presentation attribute against, such as `fill="url(#fade)"`:
/// the base URL of a document without one, whatever the document's own is.
const ATTRIBUTE_BASE: &str = "data:text/css;charset=utf-8;base64,";

/// What a `url()` resolves against when it points into the document: the document's base URL,
/// its presentation attributes', and each author stylesheet's, imported ones included. A fragment-only `url(#fade)` refers to
/// the document whichever stylesheet holds it, but Stylo resolves it against that stylesheet's
/// URL and keeps only the result; a stylesheet itself is never what a paint or clip points at.
fn local_bases(doc: &BaseDocument) -> Vec<Url> {
    let guard = doc.guard().read();
    let mut bases = vec![doc.base_url().clone()];
    bases.extend(Url::parse(ATTRIBUTE_BASE));
    let mut sheets: Vec<ServoArc<Stylesheet>> = doc
        .author_stylesheets()
        .map(|sheet| sheet.0.clone())
        .collect();
    while let Some(sheet) = sheets.pop() {
        let contents = sheet.contents.read_with(&guard);
        bases.push((*contents.url_data.0).clone());
        for rule in contents.rules(&guard) {
            if let CssRule::Import(import) = rule
                && let Some(imported) = import.read_with(&guard).stylesheet.as_sheet()
            {
                sheets.push(imported.clone());
            }
        }
    }
    bases
}

/// Initial values of the captured properties that are not inherited. An inherited property is
/// always reported, since a missing value would read as the parent's, not the initial one.
fn default_styles() -> &'static HashMap<&'static str, String> {
    use std::sync::OnceLock;
    static DEFAULTS: OnceLock<HashMap<&'static str, String>> = OnceLock::new();
    DEFAULTS.get_or_init(|| {
        [
            ("opacity", "1"),
            ("stop-color", "rgb(0, 0, 0)"),
            ("stop-opacity", "1"),
            ("direction", "ltr"),
            ("z-index", "auto"),
            ("overflow-x", "visible"),
            ("overflow-y", "visible"),
            ("position", "static"),
            ("float", "none"),
            ("flex-wrap", "nowrap"),
            ("flex-grow", "0"),
            ("flex-shrink", "1"),
            ("flex-basis", "auto"),
            ("background-color", "rgba(0, 0, 0, 0)"),
            ("background-image", "none"),
            ("background-size", "auto"),
            ("background-position", "0% 0%"),
            ("background-repeat", "repeat"),
            ("background-clip", "border-box"),
            ("background-origin", "padding-box"),
            ("mask-image", "none"),
            ("mask-size", "auto"),
            ("mask-position", "0% 0%"),
            ("mask-origin", "border-box"),
            ("mask-clip", "border-box"),
            ("mask-repeat", "repeat"),
            ("isolation", "auto"),
            ("border-top-style", "none"),
            ("border-right-style", "none"),
            ("border-bottom-style", "none"),
            ("border-left-style", "none"),
            ("border-top-width", "0px"),
            ("border-right-width", "0px"),
            ("border-bottom-width", "0px"),
            ("border-left-width", "0px"),
            ("border-top-left-radius", "0px"),
            ("border-top-right-radius", "0px"),
            ("border-bottom-right-radius", "0px"),
            ("border-bottom-left-radius", "0px"),
            ("corner-top-left-shape", "round"),
            ("corner-top-right-shape", "round"),
            ("corner-bottom-right-shape", "round"),
            ("corner-bottom-left-shape", "round"),
            ("outline-style", "none"),
            ("outline-width", "0px"),
            ("outline-offset", "0px"),
            ("box-shadow", "none"),
            ("filter", "none"),
            ("backdrop-filter", "none"),
            ("mix-blend-mode", "normal"),
            ("clip-path", "none"),
            ("transform", "none"),
            ("translate", "none"),
            ("rotate", "none"),
            ("scale", "none"),
            ("object-fit", "fill"),
            ("object-position", "50% 50%"),
            ("aspect-ratio", "auto"),
            ("text-shadow", "none"),
            ("text-decoration-line", "none"),
            ("text-overflow", "clip"),
            ("vertical-align", "baseline"),
            ("content", "normal"),
            ("grid-template-columns", "none"),
            ("grid-template-rows", "none"),
            ("top", "auto"),
            ("right", "auto"),
            ("bottom", "auto"),
            ("left", "auto"),
            ("margin-top", "0px"),
            ("margin-right", "0px"),
            ("margin-bottom", "0px"),
            ("margin-left", "0px"),
            ("padding-top", "0px"),
            ("padding-right", "0px"),
            ("padding-bottom", "0px"),
            ("padding-left", "0px"),
            ("min-width", "auto"),
            ("min-height", "auto"),
            ("max-width", "none"),
            ("max-height", "none"),
        ]
        .into_iter()
        .map(|(k, v)| (k, v.to_owned()))
        .collect()
    })
}

/// A text node's words on one line of its formatting context: their left and right edges in the
/// layout's units, and the layout offset of the first.
struct WordsOnLine {
    line: usize,
    left: f32,
    right: f32,
    first: usize,
}

/// Whether the text of `node` keeps its spaces, as `white-space: pre`, `pre-wrap`, or
/// `break-spaces` does, from the element it is in: its spaces then take room as its words do.
fn keeps_spaces(doc: &BaseDocument, node: NodeId) -> bool {
    doc.get_node(node)
        .and_then(|text| text.parent)
        .and_then(|parent| doc.get_node(parent))
        .and_then(|element| element.primary_styles())
        .is_some_and(|styles| {
            matches!(
                styles.get_inherited_text().white_space_collapse,
                WhiteSpaceCollapse::Preserve
                    | WhiteSpaceCollapse::BreakSpaces
                    | WhiteSpaceCollapse::PreserveSpaces
            )
        })
}

/// The words of every text node an inline root lays out, by the node's id, each node's lines in
/// order: one pass over the root's clusters, each found in its node through the offset map. Spaces
/// count only in text that keeps them.
fn words_by_node(doc: &BaseDocument, inline: &TextLayout) -> HashMap<NodeId, Vec<WordsOnLine>> {
    let mut words: HashMap<NodeId, Vec<WordsOnLine>> = HashMap::new();
    let mut keeps: HashMap<NodeId, bool> = HashMap::new();
    for (index, line) in inline.layout.lines().enumerate() {
        for item in line.items() {
            let PositionedLayoutItem::GlyphRun(run) = item else {
                continue;
            };
            let mut x = run.offset();
            for cluster in run.run().visual_clusters() {
                let advance = cluster.advance();
                let range = cluster.text_range();
                let start = range.start;
                // White space CSS collapses; a no-break space stays a character of the word.
                let collapsible = inline.text.get(range).is_some_and(|text| {
                    text.chars()
                        .all(|c| matches!(c, ' ' | '\t' | '\n' | '\r' | '\x0c'))
                });
                let node = (!cluster.is_hard_line_break())
                    .then(|| {
                        inline
                            .offset_map
                            .source_position(start, Affinity::Downstream)
                    })
                    .flatten()
                    .filter(|&(id, _)| {
                        !collapsible || *keeps.entry(id).or_insert_with(|| keeps_spaces(doc, id))
                    });
                if let Some((id, _)) = node {
                    let lines = words.entry(id).or_default();
                    match lines.last_mut() {
                        Some(on) if on.line == index => {
                            on.left = on.left.min(x);
                            on.right = on.right.max(x + advance);
                            on.first = on.first.min(start);
                        }
                        _ => lines.push(WordsOnLine {
                            line: index,
                            left: x,
                            right: x + advance,
                            first: start,
                        }),
                    }
                }
                x += advance;
            }
        }
    }
    words
}

/// The boxes of a text node's words, one on each line they are on, in page pixels, as a browser's
/// `Range.getClientRects` gives them, without the spaces at their ends unless the text keeps its
/// spaces, each followed by where in
/// the node's text, in UTF-16 code units as JavaScript counts them, the line's first word starts: a
/// text node beside an inline box or a forced break holds only part of its formatting context's
/// lines. Each inline root's words are found once, in `context`, for all the text it lays out.
fn text_lines(doc: &BaseDocument, context: &Context, node: &Node, source: &str) -> Option<Value> {
    let root = node
        .with(node.layout_parent.get()?)
        .inline_root_ancestor()?;
    let inline = root.element_data()?.inline_layout_data.as_ref()?;
    let mut cache = context.words.borrow_mut();
    let words = cache
        .entry(root.id)
        .or_insert_with(|| words_by_node(doc, inline))
        .get(&node.id)?;
    let origin = root.absolute_position(0.0, 0.0);
    let layout = root.unrounded_layout();
    let inset = layout.padding + layout.border;
    let (ox, oy) = (
        origin.x + inset.left,
        origin.y + inset.top + inline.block_offset,
    );
    let scale = inline.layout.scale();
    let lines: Vec<_> = inline.layout.lines().collect();
    let rects: Vec<Value> = words
        .iter()
        .filter_map(|on| {
            let m = lines.get(on.line)?.metrics();
            let start = inline
                .offset_map
                .source_position(on.first, Affinity::Downstream)
                .and_then(|(_, byte)| source.get(..byte))
                .map_or(0, |before| before.encode_utf16().count());
            Some(json!([
                ox + on.left / scale,
                oy + m.block_min_coord / scale,
                (on.right - on.left) / scale,
                (m.block_max_coord - m.block_min_coord) / scale,
                start,
            ]))
        })
        .collect();
    (!rects.is_empty()).then_some(Value::Array(rects))
}

/// The lines of an inline formatting context: their boxes, baselines, and text.
fn lines(node: &Node, origin: (f32, f32)) -> Option<Value> {
    let inline = node.element_data()?.inline_layout_data.as_ref()?;
    let layout = node.unrounded_layout();
    let inset = layout.padding + layout.border;
    let (ox, oy) = (
        origin.0 + inset.left,
        origin.1 + inset.top + inline.block_offset,
    );
    let scale = inline.layout.scale();
    let lines: Vec<Value> = inline
        .layout
        .lines()
        .map(|line| {
            let m = line.metrics();
            let mut runs = Vec::new();
            for item in line.items() {
                match item {
                    PositionedLayoutItem::GlyphRun(run) => {
                        let range = run.run().text_range();
                        runs.push(json!({
                            "node": run.style().brush.id.as_u64(),
                            "x": ox + run.offset() / scale,
                            "width": run.advance() / scale,
                            "text": inline.text.get(range).unwrap_or_default(),
                        }));
                    }
                    PositionedLayoutItem::InlineBox(b) => runs.push(json!({
                        "box": b.id,
                        "x": ox + b.x / scale,
                        "width": b.width / scale,
                    })),
                }
            }
            // Floats push runs aside without moving the line's own offset, so the runs place it.
            let left = runs
                .iter()
                .filter_map(|r| r["x"].as_f64())
                .fold(f64::INFINITY, f64::min);
            let right = runs
                .iter()
                .filter_map(|r| Some(r["x"].as_f64()? + r["width"].as_f64()?))
                .fold(f64::NEG_INFINITY, f64::max);
            #[expect(
                clippy::cast_possible_truncation,
                reason = "the runs' coordinates are `f32` layout values read back as JSON numbers"
            )]
            let (x, width) = if left.is_finite() && right.is_finite() {
                (left as f32, (right - left) as f32)
            } else {
                (ox + m.offset / scale, m.advance / scale)
            };
            json!({
                "x": x,
                "y": oy + m.block_min_coord / scale,
                "width": width,
                "height": (m.block_max_coord - m.block_min_coord) / scale,
                "baseline": oy + m.baseline / scale,
                "runs": runs,
            })
        })
        .collect();
    Some(Value::Array(lines))
}

/// Half the gutter a table with collapsed borders lays its borders out in, across and down, when
/// it lays them out between its cells, as Blitz does for cells with a border.
fn collapsed_half_gutter(el: &blitz_dom::node::ElementData) -> Option<(f32, f32)> {
    let SpecialElementData::TableRoot(table) = &el.special_data else {
        return None;
    };
    let collapsed =
        table.border_collapse == BorderCollapse::Collapse && table.border_style.is_some();
    collapsed.then(|| {
        (
            table.collapsed_gutter.width / 2.0,
            table.collapsed_gutter.height / 2.0,
        )
    })
}

fn display_inside(node: &Node) -> Option<DisplayInside> {
    node.primary_styles()
        .map(|styles| styles.get_box().display.inside())
}

/// Whether a box is one of a table's rows, row groups, or cells, which collapsed borders split.
fn is_table_part(node: &Node) -> bool {
    display_inside(node).is_some_and(|inside| {
        matches!(
            inside,
            DisplayInside::TableRowGroup
                | DisplayInside::TableHeaderGroup
                | DisplayInside::TableFooterGroup
                | DisplayInside::TableRow
                | DisplayInside::TableCell
        )
    })
}

/// What capturing every node of a document needs.
struct Context {
    local: Vec<Url>,
    /// Set when the capture reports which custom properties styles come from.
    root: Option<Root>,
    /// The words of each inline root's text nodes, by the root's id, found once for all of them.
    words: RefCell<HashMap<NodeId, HashMap<NodeId, Vec<WordsOnLine>>>>,
}

fn attributes(el: &blitz_dom::node::ElementData) -> Map<String, Value> {
    let attrs = el.attrs().iter();
    attrs
        .map(|a| {
            // `xlink:href` and `href` are different attributes, so the prefix stays in the key.
            let key = match &a.name.prefix {
                Some(prefix) => format!("{prefix}:{}", a.name.local),
                None => a.name.local.to_string(),
            };
            (key, a.value.clone().into())
        })
        .collect()
}

/// The lines of an element's own text. Text a flex container or a grid holds among its items is
/// laid out in anonymous blocks, which live outside the DOM; their lines are the element's own
/// text's, as a browser reports them.
fn own_lines(doc: &BaseDocument, node: &Node) -> Vec<Value> {
    let anonymous = node.anonymous_blocks.iter();
    std::iter::once(node)
        .chain(anonymous.filter_map(|&id| doc.get_node(id)))
        .filter_map(|block| {
            let at = block.absolute_position(0.0, 0.0);
            match lines(block, (at.x, at.y)) {
                Some(Value::Array(lines)) => Some(lines),
                _ => None,
            }
        })
        .flatten()
        .collect()
}

/// Captures a node and its subtree. `half_gutter` is half the collapsed-border gutter of the
/// table a row, row group, or cell belongs to: Blitz lays collapsed borders out between the
/// cells, where CSS gives each cell half of every border it shares (CSS 2.1 §17.6.2), so those
/// boxes grow by it on each side to be the boxes a browser reports.
fn capture_node(
    doc: &BaseDocument,
    context: &Context,
    scope: &Scope,
    node: &Node,
    out: &mut Vec<Value>,
    parent: Option<usize>,
    half_gutter: Option<(f32, f32)>,
) {
    let index = out.len();
    let mut entry = Map::new();
    entry.insert("id".into(), node.id.as_u64().into());
    if let Some(parent) = parent {
        entry.insert("parent".into(), parent.into());
    }

    if let Some(text) = node.text_data() {
        entry.insert("text".into(), text.content.clone().into());
        if let Some(rects) = text_lines(doc, context, node, &text.content) {
            entry.insert("rects".into(), rects);
        }
        out.push(Value::Object(entry));
        return;
    }
    let Some(el) = node.element_data() else {
        // Document, comment, or doctype: walk its children only.
        for &child in &node.children {
            capture_node(doc, context, scope, &doc.tree()[child], out, parent, None);
        }
        return;
    };

    let part_gutter = half_gutter.filter(|_| is_table_part(node));
    let (gx, gy) = part_gutter.unwrap_or((0.0, 0.0));
    let pos = node.absolute_position(0.0, 0.0);
    let size = node.final_layout().size;
    // A table's rows and cells pass its gutter on; a cell's content belongs to no table.
    let is_cell = display_inside(node) == Some(DisplayInside::TableCell);
    let child_gutter = collapsed_half_gutter(el).or(part_gutter.filter(|_| !is_cell));
    entry.insert("tag".into(), el.name.local.to_string().into());
    let attrs = attributes(el);
    if !attrs.is_empty() {
        entry.insert("attrs".into(), Value::Object(attrs));
    }
    entry.insert(
        "box".into(),
        rect(
            pos.x - gx,
            pos.y - gy,
            size.width + 2.0 * gx,
            size.height + 2.0 * gy,
        ),
    );
    if let Some(image) = el.image_data() {
        let kind = match image {
            blitz_dom::node::ImageData::Raster(r) => format!("raster {}x{}", r.width, r.height),
            blitz_dom::node::ImageData::Svg(_) => "svg".to_owned(),
            _ => "other".to_owned(),
        };
        entry.insert("image".into(), kind.into());
    }
    entry.insert("style".into(), styles(doc, node, &context.local));
    if let Some(computed) = computed(node) {
        entry.insert("computed".into(), computed);
    }
    let passed = context.root.as_ref().map(|root| {
        let (references, passed) =
            references::of(doc, node, root, scope, &doc.guard().read(), PROPERTIES);
        entry.insert("references".into(), references);
        passed
    });
    let scope = passed.as_ref().unwrap_or(scope);

    if let Some(fragments) = node.inline_fragment_boxes() {
        let root = node
            .inline_root_ancestor()
            .map(|r| r.absolute_position(0.0, 0.0));
        let (rx, ry) = root.map_or((0.0, 0.0), |p| (p.x, p.y));
        let rects: Vec<Value> = fragments
            .map(|r| rect(rx + r.left, ry + r.top, r.right - r.left, r.bottom - r.top))
            .collect();
        entry.insert("fragments".into(), Value::Array(rects));
    }
    let own_lines = own_lines(doc, node);
    if !own_lines.is_empty() {
        entry.insert("lines".into(), Value::Array(own_lines));
    }
    out.push(Value::Object(entry));

    let pseudo = |id: Option<NodeId>| id.and_then(|id| doc.get_node(id));
    if let Some(before) = pseudo(el.before) {
        capture_pseudo(doc, context, scope, before, "::before", out, index);
    }
    for &child in &node.children {
        capture_node(
            doc,
            context,
            scope,
            &doc.tree()[child],
            out,
            Some(index),
            child_gutter,
        );
    }
    if let Some(after) = pseudo(el.after) {
        capture_pseudo(doc, context, scope, after, "::after", out, index);
    }
    capture_field_text(doc, context, scope, node, out, index);
}

/// Where a generated node with no node of its own in the document, such as a field's
/// `::placeholder`, is numbered: past every node's id, so it is the same in every mode.
const GENERATED_IDS: u64 = 1 << 40;

/// The text a text field shows: its value, or, while it is empty, its placeholder. Blitz lays
/// neither out as a node of the document, so the field holds a block of its own for it: a
/// `::placeholder` styled by the rules that target it, or a `::value` in the field's text style.
/// The block has the width of the field's content box and one line's height: centered in an
/// input, at the top of a textarea. It holds no lines.
fn capture_field_text(
    doc: &BaseDocument,
    context: &Context,
    scope: &Scope,
    node: &Node,
    out: &mut Vec<Value>,
    parent: usize,
) {
    let Some(el) = node.element_data() else {
        return;
    };
    let Some(input) = el.text_input_data() else {
        return;
    };
    let value = input.editor.raw_text().to_string();
    let (tag, pseudo, text) = if value.is_empty() {
        let placeholder = el.attr(LocalName::from("placeholder")).unwrap_or_default();
        (
            "::placeholder",
            PseudoElement::Placeholder,
            placeholder.to_owned(),
        )
    } else if el.attr(LocalName::from("type")) == Some("password") {
        // A password shows a bullet for each character, as browsers draw it.
        let bullets = "\u{2022}".repeat(value.chars().count());
        (
            "::value",
            PseudoElement::ServoTextControlInnerEditor,
            bullets,
        )
    } else {
        ("::value", PseudoElement::ServoTextControlInnerEditor, value)
    };
    if text.is_empty() {
        return;
    }
    let Some(style) = doc.lazy_pseudo_style(node.id, &pseudo) else {
        return;
    };
    let multiline = input.is_multiline;
    let id = GENERATED_IDS + node.id.as_u64();
    let layout = node.final_layout();
    let at = node.absolute_position(0.0, 0.0);
    let (border, padding) = (layout.border, layout.padding);
    let content_height =
        layout.size.height - border.top - border.bottom - padding.top - padding.bottom;
    // One line centered in an input, and lines from the top of a textarea, which wrap there.
    let height = line_height(&style).min(content_height);
    let top = if multiline {
        0.0
    } else {
        (content_height - height) / 2.0
    };
    let mut entry = Map::new();
    entry.insert("id".into(), id.into());
    entry.insert("parent".into(), parent.into());
    entry.insert("tag".into(), tag.into());
    entry.insert(
        "box".into(),
        rect(
            at.x + border.left + padding.left,
            at.y + border.top + padding.top + top,
            layout.size.width - border.left - border.right - padding.left - padding.right,
            height,
        ),
    );
    let mut values = style_values(&style);
    if let Value::Object(values) = &mut values {
        values.insert("display".into(), "block".into());
        if !multiline {
            values.insert("white-space".into(), "nowrap".into());
        }
    }
    entry.insert("style".into(), values);
    if let Some(root) = &context.root {
        let (references, _) = references::of_style(
            doc,
            node,
            &style,
            root,
            scope,
            &doc.guard().read(),
            PROPERTIES,
        );
        entry.insert("references".into(), references);
    }
    let index = out.len();
    out.push(Value::Object(entry));
    out.push(json!({ "id": id + GENERATED_IDS, "parent": index, "text": text }));
}

/// The height of one line of a style's text, in pixels: its `line-height`, or 1.2 times its font
/// size for `normal`, as browsers take it.
fn line_height(style: &ComputedValues) -> f32 {
    let font = style.get_font();
    let size = font.font_size.computed_size().px();
    match &font.line_height {
        LineHeight::Normal => size * 1.2,
        LineHeight::Number(number) => number.0 * size,
        LineHeight::Length(length) => length.0.px(),
    }
}

/// A style's computed values of `PROPERTIES`, for a style no node has, so none are resolved
/// against a box; those at a fixed initial value are left out, as `styles` leaves them.
fn style_values(style: &ComputedValues) -> Value {
    style_entries(|property| {
        let id = PropertyDeclarationId::Longhand(references::longhand(property)?);
        Some(style.computed_value_to_string(id))
    })
}

fn capture_pseudo(
    doc: &BaseDocument,
    context: &Context,
    scope: &Scope,
    node: &Node,
    tag: &str,
    out: &mut Vec<Value>,
    parent: usize,
) {
    let before = out.len();
    capture_node(doc, context, scope, node, out, Some(parent), None);
    if let Some(Value::Object(entry)) = out.get_mut(before) {
        entry.insert("tag".into(), tag.into());
    }
}

/// A time, in seconds, past the end of any transition or animation iteration a page sets.
const SETTLED_TIME: f64 = 1_000_000.0;

/// Resolves the document's styles and layout as they settle. A change since the last capture,
/// such as a mode's restyle, starts the transitions the page declares for it, at time zero; read
/// then, they would show the styles before the change. Resolving again later ends them, and an
/// animation that runs once. Stylo moves an animation on by one iteration per resolve, so one
/// that runs several times is still running.
fn settle(doc: &mut BaseDocument) {
    doc.resolve(0.0);
    if doc.is_animating() {
        doc.resolve(SETTLED_TIME);
    }
}

/// The document laid out; with `references`, also the root's custom properties and, for each
/// element, the properties whose values come from them.
pub fn capture(references: bool) -> String {
    with_session(|s| {
        s.doc.handle_messages();
        settle(&mut s.doc);
        let mut root = references
            .then(|| Root::of(&s.doc, &s.doc.guard().read()))
            .flatten();
        let root_styles = s.doc.try_root_element().and_then(|element| {
            element
                .primary_styles()
                .map(|styles| ServoArc::clone(&styles))
        });
        if let (Some(root), Some(styles)) = (root.as_mut(), root_styles) {
            root.type_values(s.doc.stylist_device(), &styles);
        }
        let doc = &s.doc;
        let mut nodes = Vec::new();
        let context = Context {
            local: local_bases(doc),
            root,
            words: RefCell::default(),
        };
        let scope = Scope::default();
        let root = doc.root_node();
        capture_node(doc, &context, &scope, root, &mut nodes, None, None);
        let (w, h) = doc.viewport().window_size;
        // Values the nodes leave out are these; the host fills them back in.
        let initial: Map<String, Value> = default_styles()
            .iter()
            .map(|(property, value)| ((*property).to_owned(), value.clone().into()))
            .collect();
        let mut out =
            json!({ "engine": "blitz", "viewport": [w, h], "initial": initial, "nodes": nodes });
        if let Some(root) = &context.root {
            out["variables"] = root.to_json();
        }
        out.to_string()
    })
}

// ---------------------------------------------------------------------------------------------
// WASM ABI: strings and bytes cross as (pointer, length); results go through one output buffer.

//
// The host's contract: every (pointer, length) an export takes is a buffer the host got from
// `alloc` with that length and filled, and frees with `dealloc` after the call returns
// (`#withBytes` in `src/engine.ts`). An export reads it only during the call.
#[cfg(target_arch = "wasm32")]
mod abi {
    use std::alloc::{Layout, alloc as raw_alloc, dealloc as raw_dealloc};
    use std::cell::RefCell;

    thread_local! {
        static OUTPUT: RefCell<Vec<u8>> = const { RefCell::new(Vec::new()) };
    }

    fn set_output(bytes: Vec<u8>) -> usize {
        let len = bytes.len();
        OUTPUT.set(bytes);
        len
    }

    /// The bytes of a buffer the host passes.
    ///
    /// # Safety
    ///
    /// `ptr` and `len` follow the host's contract above, and the slice is not kept past the call.
    unsafe fn bytes<'a>(ptr: *const u8, len: usize) -> &'a [u8] {
        if len == 0 {
            &[]
        } else {
            // SAFETY: by the contract, `ptr` points at `len` initialized bytes `alloc` returned.
            unsafe { std::slice::from_raw_parts(ptr, len) }
        }
    }

    /// The UTF-8 text of a buffer the host passes, or `""` when it is not UTF-8.
    ///
    /// # Safety
    ///
    /// As for `bytes`.
    unsafe fn text<'a>(ptr: *const u8, len: usize) -> &'a str {
        // SAFETY: the caller holds `bytes`' contract.
        std::str::from_utf8(unsafe { bytes(ptr, len) }).unwrap_or_default()
    }

    /// One byte per byte, at least one, so no allocation is zero-sized. A length no layout holds
    /// traps: the host writes into what `alloc` returns without checking it.
    #[expect(
        clippy::expect_used,
        reason = "a trap is the only answer the host reads for a buffer it cannot have"
    )]
    fn layout(len: usize) -> Layout {
        Layout::from_size_align(len.max(1), 1).expect("a buffer length within `isize::MAX`")
    }

    #[unsafe(no_mangle)]
    pub extern "C" fn alloc(len: usize) -> *mut u8 {
        // SAFETY: `layout` has a nonzero size.
        unsafe { raw_alloc(layout(len)) }
    }

    #[unsafe(no_mangle)]
    pub extern "C" fn dealloc(ptr: *mut u8, len: usize) {
        // SAFETY: the host frees a buffer `alloc` returned for the same `len`, so the same layout.
        unsafe { raw_dealloc(ptr, layout(len)) }
    }

    #[unsafe(no_mangle)]
    pub extern "C" fn output_ptr() -> *const u8 {
        OUTPUT.with_borrow(Vec::as_ptr)
    }

    /// The decoded font in the output buffer; returns its length.
    #[unsafe(no_mangle)]
    pub extern "C" fn font_decode(ptr: *const u8, len: usize) -> usize {
        // SAFETY: the host passes its buffers by the contract above.
        set_output(super::font_decode(unsafe { bytes(ptr, len) }))
    }

    #[unsafe(no_mangle)]
    pub extern "C" fn fonts_reset() {
        super::fonts_reset();
    }

    #[unsafe(no_mangle)]
    pub extern "C" fn font_add(
        ptr: *const u8,
        len: usize,
        alias: *const u8,
        alias_len: usize,
    ) -> usize {
        // SAFETY: the host passes its buffers by the contract above.
        let alias = unsafe { text(alias, alias_len) };
        super::font_add(
            // SAFETY: the host passes its buffers by the contract above.
            unsafe { bytes(ptr, len) },
            (!alias.is_empty()).then_some(alias),
        )
    }

    /// `families` is a newline-separated list.
    #[unsafe(no_mangle)]
    pub extern "C" fn font_generic(g: *const u8, g_len: usize, f: *const u8, f_len: usize) -> bool {
        // SAFETY: the host passes its buffers by the contract above.
        let families: Vec<&str> = unsafe { text(f, f_len) }.lines().collect();
        // SAFETY: the host passes its buffers by the contract above.
        super::font_generic(unsafe { text(g, g_len) }, &families)
    }

    #[unsafe(no_mangle)]
    pub extern "C" fn open(
        html: *const u8,
        html_len: usize,
        url: *const u8,
        url_len: usize,
        w: u32,
        h: u32,
    ) {
        // SAFETY: the host passes its buffers by the contract above.
        let url = unsafe { text(url, url_len) };
        super::open(
            // SAFETY: the host passes its buffers by the contract above.
            unsafe { text(html, html_len) },
            (!url.is_empty()).then_some(url),
            w,
            h,
        );
    }

    /// The pending requests as JSON `[[id, url], …]`.
    #[unsafe(no_mangle)]
    pub extern "C" fn pump() -> usize {
        set_output(serde_json::to_vec(&super::pump()).unwrap_or_default())
    }

    #[unsafe(no_mangle)]
    pub extern "C" fn provide(
        id: u32,
        url: *const u8,
        url_len: usize,
        data: *const u8,
        data_len: usize,
    ) {
        super::provide(
            id,
            // SAFETY: the host passes its buffers by the contract above.
            unsafe { text(url, url_len) },
            // SAFETY: the host passes its buffers by the contract above.
            unsafe { bytes(data, data_len) }.to_vec(),
        );
    }

    #[unsafe(no_mangle)]
    pub extern "C" fn fail(id: u32) {
        super::fail(id);
    }

    /// Takes the root element's attributes as a JSON object of strings.
    #[unsafe(no_mangle)]
    pub extern "C" fn restyle(ptr: *const u8, len: usize) {
        // SAFETY: the host passes its buffers by the contract above.
        let text = unsafe { text(ptr, len) };
        if let Ok(serde_json::Value::Object(attributes)) = serde_json::from_str(text) {
            super::restyle(&attributes);
        }
    }

    #[unsafe(no_mangle)]
    pub extern "C" fn capture(references: bool) -> usize {
        set_output(super::capture(references).into_bytes())
    }
}
