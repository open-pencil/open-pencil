//! Raw exports for WebAssembly hosts, with no binding generator: the host copies a `.fig` file
//! into memory from `alloc` and reads its variables back as JSON, each resolved in every mode
//! of its collection, as `packages/fig/tests/crate/` compares them with the TypeScript reader.

#![expect(
    clippy::cast_possible_truncation,
    clippy::cast_possible_wrap,
    reason = "the host reads lengths as `i32`, with -1 for an error; JSON for one document's \
              variables stays far below 2^31 bytes"
)]

use std::cell::RefCell;

use open_pencil_fig::index::guid_string;
use open_pencil_fig::{Document, Expansion, Properties};
use serde::Serialize;
use serde_json::{Value as Json, json};

use open_pencil_fig::model::NodeChange;

use crate::bindings::{BoundValue, Field, Target, apply, bound_values};
use crate::convert::layer;
use crate::tree::{Links, OverriddenField, Overrides, SourceMetadata, Tree};
use crate::variables::{Code, Diagnostic, Error, Literal, Memo, Variables};

thread_local! {
    /// The last result: JSON, or why the file could not be read.
    static RESULT: RefCell<String> = const { RefCell::new(String::new()) };
}

/// Bytes for the host to fill, then hand to `read_variables`, which frees them.
#[unsafe(no_mangle)]
pub extern "C" fn alloc(length: usize) -> *mut u8 {
    Box::into_raw(vec![0u8; length].into_boxed_slice()).cast()
}

/// Takes back the bytes `alloc` gave the host.
///
/// # Safety
/// `pointer` and `length` must come from one `alloc` call, and nothing may use them after.
unsafe fn taken(pointer: *mut u8, length: usize) -> Box<[u8]> {
    // SAFETY: `alloc` leaked a boxed slice of this length at this address.
    unsafe { Box::from_raw(core::ptr::slice_from_raw_parts_mut(pointer, length)) }
}

#[unsafe(no_mangle)]
pub extern "C" fn result() -> *const u8 {
    RESULT.with_borrow(|result| result.as_ptr())
}

/// The scene graph's name for why a variable does not resolve: `VariableResolutionError`'s code,
/// or `formula` for a formula that does not compute.
fn code(error: &Error) -> &'static str {
    match error {
        Error::Resolution { code, .. } => match code {
            Code::Cycle => "cycle",
            Code::Depth => "depth",
            Code::MissingVariable => "missing-variable",
            Code::MissingValue => "missing-value",
            Code::Type => "type",
            Code::NonFinite => "non-finite",
        },
        Error::Formula(_) => "formula",
    }
}

fn to_json(value: &impl Serialize) -> Json {
    serde_json::to_value(value).unwrap_or(Json::Null)
}

/// Every variable in every mode of its collection, other collections in their defaults:
/// `strict` as `resolveVariableInModes` gives it or the code it fails with, `drawn` as
/// `resolveVariable` gives it.
fn resolutions(variables: &Variables) -> Json {
    let mut resolved = serde_json::Map::new();
    for variable in variables.variables() {
        let Some(collection) = variables.collection(&variable.collection_id) else {
            continue;
        };
        let mut modes = serde_json::Map::new();
        for mode in &collection.modes {
            let mode_for = |id: &str| {
                if id == collection.id {
                    mode.id.clone()
                } else {
                    variables.default_mode(id).to_owned()
                }
            };
            let strict = match variables.resolve_strictly(&variable.id, &mode_for, &mut Memo::new())
            {
                Ok(value) => json!({ "value": to_json(&value) }),
                Err(error) => json!({ "error": code(&error) }),
            };
            let drawn: Option<Literal> = variables.resolve(&variable.id, Some(&mode.id));
            modes.insert(
                mode.id.clone(),
                json!({ "strict": strict, "drawn": to_json(&drawn) }),
            );
        }
        resolved.insert(variable.id.clone(), Json::Object(modes));
    }
    Json::Object(resolved)
}

fn read(file: &[u8]) -> Result<Json, String> {
    let document = Document::open(file).map_err(|error| error.to_string())?;
    let (variables, diagnostics): (Variables, Vec<Diagnostic>) =
        Variables::read(&document).map_err(|error| error.to_string())?;
    Ok(json!({
        "collections": variables.collections().map(to_json).collect::<Vec<_>>(),
        "variables": variables.variables().map(to_json).collect::<Vec<_>>(),
        "diagnostics": to_json(&diagnostics),
        "resolved": resolutions(&variables),
    }))
}

fn binds_size(values: &[(Target, BoundValue)]) -> bool {
    values.iter().any(|(target, _)| {
        matches!(
            target,
            Target::Field(Field::Width) | Target::Field(Field::Height)
        )
    })
}

/// The width and height a record holds once `apply` writes a layer's bound values into it, for
/// a layer that binds a size, so a host can check the record against its own layer.
fn applied_size(record: &NodeChange, values: &[(Target, BoundValue)]) -> Json {
    if !binds_size(values) {
        return json!({});
    }
    let mut record = record.clone();
    apply(&mut record, values);
    let size = record.size();
    json!({
        "width": size.map(|size| size.x),
        "height": size.map(|size| size.y),
    })
}

/// Every page by its id, with what `layers` gives for its occurrences, in tree order.
fn pages(
    document: &Document,
    layers: impl Fn(&Expansion<'_>, &Properties<'_>) -> open_pencil_fig::Result<Vec<Json>>,
) -> open_pencil_fig::Result<Json> {
    let mut pages = Vec::new();
    for (page, record) in document.index.pages.iter().enumerate() {
        let Some(expansion) = document.expand_page(page) else {
            continue;
        };
        let layers = layers(&expansion, &document.properties(&expansion)?)?;
        let id = guid_string(document.index.records[*record].guid);
        pages.push(json!({ "id": id, "layers": layers }));
    }
    Ok(json!({ "pages": pages }))
}

/// Every layer of every page with the values its bindings give it, by the scene graph's key
/// for each binding, the size its record holds once they are applied, and its name, so a host
/// can pair the layers with its own.
fn bindings(file: &[u8]) -> Result<Json, String> {
    let document = Document::open(file).map_err(|error| error.to_string())?;
    let (variables, _) = Variables::read(&document).map_err(|error| error.to_string())?;
    pages(&document, |expansion, properties| {
        let mut layers = Vec::with_capacity(expansion.occurrences.len());
        for occurrence in expansion.occurrences.keys() {
            let name = properties.of(occurrence)?.name().cloned();
            layers.push(json!({ "name": name, "values": {}, "applied": {} }));
        }
        for layer in bound_values(&document, expansion, properties, &variables)? {
            let applied = applied_size(&*properties.of(layer.occurrence)?, &layer.values);
            let Some(Json::Object(entry)) = layers.get_mut(usize::from(layer.occurrence)) else {
                continue;
            };
            if let Some(Json::Object(values)) = entry.get_mut("values") {
                for (target, value) in layer.values {
                    values.insert(target.key(), to_json(&value));
                }
            }
            entry.insert("applied".to_owned(), applied);
        }
        Ok(layers)
    })
    .map_err(|error| error.to_string())
}

/// Every layer of every page as its record alone makes it, the page first, before any variable
/// gives it a value; `null` for a record that makes no layer.
fn layers(file: &[u8]) -> Result<Json, String> {
    let document = Document::open(file).map_err(|error| error.to_string())?;
    let blobs = document.blobs().map_err(|error| error.to_string())?;
    pages(&document, |expansion, properties| {
        expansion
            .occurrences
            .keys()
            .map(|occurrence| Ok(to_json(&layer(&*properties.of(occurrence)?, &blobs))))
            .collect()
    })
    .map_err(|error| error.to_string())
}

/// A layer as a host compares it with its own: its place in the tree, by ids, and its links.
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct TreeLayer<'t> {
    id: &'t str,
    parent_id: Option<&'t str>,
    child_ids: Vec<&'t str>,
    component_id: Option<&'t str>,
    #[serde(flatten)]
    links: Links,
    overrides: Json,
    source: Json,
}

/// The fields an instance overrides, by the path of the layer they are on, its own under an empty
/// one; a swap to a component the file lacks names it after its field.
fn overridden(overrides: &Overrides) -> Json {
    let layers = overrides.layers.iter();
    let layers = layers.map(|(path, fields)| (path.as_str(), fields));
    [("", &overrides.own)]
        .into_iter()
        .chain(layers)
        .filter(|(_, fields)| !fields.fields.is_empty())
        .map(|(path, fields)| {
            let names = fields.fields.iter().map(|field| {
                let missing = fields.missing_component.as_ref();
                match missing.filter(|_| *field == OverriddenField::COMPONENT) {
                    Some(missing) => format!("{field} {missing}"),
                    None => field.to_string(),
                }
            });
            let mut names: Vec<String> = names.collect();
            names.sort_unstable();
            (path.to_owned(), json!(names))
        })
        .collect::<serde_json::Map<_, _>>()
        .into()
}

/// What a layer keeps of its record, as the scene graph's `SourceMetadata` holds it, with each
/// blob as its index in the file. The fields edited since the file was read, always none, are
/// left out.
fn source(id: &str, source: &SourceMetadata) -> Json {
    let record = source.record.as_deref();
    let symbol = record.and_then(NodeChange::symbol_data);
    let mut raw = to_json(&source.raw_fields());
    if !source.property_copies.is_empty() {
        let guid = |id: &str| -> Json {
            let parts: Vec<u32> = id.split(':').filter_map(|part| part.parse().ok()).collect();
            json!({ "sessionID": parts.first(), "localID": parts.get(1) })
        };
        let copies = source.property_copies.iter().map(|(copy, property)| {
            json!({ "id": guid(copy), "parentPropDefId": guid(property), "keptBy": id })
        });
        raw["componentPropDefs"] = copies.collect();
    }
    json!({
        "format": record.map(|_| "fig"),
        "id": record.and_then(NodeChange::guid).map(|guid| guid_string(guid.packed())),
        "orderKey": source.order_key,
        "fig": {
            "rawSize": record.and_then(NodeChange::size),
            "rawTransform": record.and_then(NodeChange::transform),
            "rawNodeFields": raw,
            "layout": *source.layout,
            "symbolOverrides": symbol
                .and_then(|symbol| symbol.symbol_overrides.as_deref())
                .unwrap_or_default(),
            "componentPropAssignments": record
                .and_then(NodeChange::component_prop_assignments)
                .map(Vec::as_slice)
                .unwrap_or_default(),
            "hiddenSlotAssignments": source.hidden_slot_assignments,
            "derivedSymbolData": record
                .and_then(NodeChange::derived_symbol_data)
                .map(Vec::as_slice)
                .unwrap_or_default(),
            "derivedSymbolDataLayoutVersion":
                record.and_then(NodeChange::derived_symbol_data_layout_version),
            "uniformScaleFactor": source.uniform_scale_factor,
        },
    })
}

fn tree_layers(tree: &Tree<'_>) -> Result<Json, crate::tree::Error> {
    let id = |layer| tree[layer].id.as_str();
    let links = tree.links()?;
    let mut overrides = tree.overrides(&links)?;
    let sources = tree.sources(&links, &overrides)?;
    let layers = tree.ids().zip(tree.layers()).zip(links).zip(&sources);
    let layers = layers.map(|(((at, layer), links), kept)| TreeLayer {
        id: &layer.id,
        parent_id: layer.parent.map(id),
        child_ids: layer.children.iter().copied().map(id).collect(),
        component_id: layer.component.map(id),
        links,
        overrides: overridden(&overrides.remove(&at).unwrap_or_default()),
        source: source(&layer.id, kept),
    });
    Ok(layers.map(|layer| to_json(&layer)).collect())
}

/// The layers a document holds with each page opened on its own, by the page's id, and with
/// every page opened in turn.
fn trees(file: &[u8]) -> Result<Json, String> {
    let document = Document::open(file).map_err(|error| error.to_string())?;
    let read = || -> Result<Json, crate::tree::Error> {
        let mut pages = Vec::new();
        let mut all = Tree::open(&document)?;
        for (page, record) in document.index.pages.iter().enumerate() {
            let alone = Tree::open(&document)?.load_page(page)?;
            all = all.load_page(page)?;
            let id = guid_string(document.index.records[*record].guid);
            pages.push(json!({ "id": id, "layers": tree_layers(&alone)? }));
        }
        Ok(json!({ "pages": pages, "all": tree_layers(&all)? }))
    };
    read().map_err(|error| error.to_string())
}

/// Writes `result` as `read_variables` does and gives its status.
fn finish(result: Result<Json, String>) -> i32 {
    let (text, status) = match result {
        Ok(json) => {
            let text = json.to_string();
            let length = text.len() as i32;
            (text, length)
        }
        Err(error) => (error, -1),
    };
    RESULT.with_borrow_mut(|result| *result = text);
    status
}

/// Reads what each layer of the `.fig` file the host wrote at `pointer` takes from its
/// variables. Returns the length of the JSON at `result`, or -1 with `result` holding why.
///
/// # Safety
/// `pointer` and `length` must come from one `alloc` call, and the host must not use them after.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn read_bindings(pointer: *mut u8, length: usize) -> i32 {
    // SAFETY: the caller passes back what `alloc` gave.
    let file = unsafe { taken(pointer, length) };
    finish(bindings(&file))
}

/// Reads the layers the records of the `.fig` file the host wrote at `pointer` make. Returns the
/// length of the JSON at `result`, or -1 with `result` holding why.
///
/// # Safety
/// `pointer` and `length` must come from one `alloc` call, and the host must not use them after.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn read_layers(pointer: *mut u8, length: usize) -> i32 {
    // SAFETY: the caller passes back what `alloc` gave.
    let file = unsafe { taken(pointer, length) };
    finish(layers(&file))
}

/// Reads the tree of layers the `.fig` file the host wrote at `pointer` opens as. Returns the
/// length of the JSON at `result`, or -1 with `result` holding why.
///
/// # Safety
/// `pointer` and `length` must come from one `alloc` call, and the host must not use them after.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn read_trees(pointer: *mut u8, length: usize) -> i32 {
    // SAFETY: the caller passes back what `alloc` gave.
    let file = unsafe { taken(pointer, length) };
    finish(trees(&file))
}

/// Reads the variables of the `.fig` file the host wrote at `pointer`. Returns the length of the
/// JSON at `result`, or -1 with `result` holding why the file could not be read.
///
/// # Safety
/// `pointer` and `length` must come from one `alloc` call, and the host must not use them after.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn read_variables(pointer: *mut u8, length: usize) -> i32 {
    // SAFETY: the caller passes back what `alloc` gave.
    let file = unsafe { taken(pointer, length) };
    finish(read(&file))
}

/// The length of `result` after a failed `read_variables`.
#[unsafe(no_mangle)]
pub extern "C" fn result_length() -> usize {
    RESULT.with_borrow(String::len)
}
