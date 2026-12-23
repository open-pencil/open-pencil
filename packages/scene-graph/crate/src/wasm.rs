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

use open_pencil_fig::Document;
use serde::Serialize;
use serde_json::{Value as Json, json};

use open_pencil_fig::model::NodeChange;

use crate::bindings::{BoundValue, Field, Target, apply, bound_values};
use crate::convert::{Blobs, layer};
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

/// Every layer of every page with the values its bindings give it, by the scene graph's key
/// for each binding, the size its record holds once they are applied, and its name, so a host
/// can pair the layers with its own.
fn bindings(file: &[u8]) -> Result<Json, String> {
    let document = Document::open(file).map_err(|error| error.to_string())?;
    let (variables, _) = Variables::read(&document).map_err(|error| error.to_string())?;
    let mut pages = Vec::new();
    for page in 0..document.index.pages.len() {
        let Some(expansion) = document.expand_page(page) else {
            continue;
        };
        let properties = document
            .properties(&expansion)
            .map_err(|error| error.to_string())?;
        let mut layers: Vec<Json> = Vec::with_capacity(expansion.occurrences.len());
        for occurrence in expansion.occurrences.keys() {
            let name = properties
                .of(occurrence)
                .map_err(|error| error.to_string())?
                .name()
                .cloned();
            layers.push(json!({ "name": name, "values": {}, "applied": {} }));
        }
        let bound = bound_values(&document, &expansion, &properties, &variables)
            .map_err(|error| error.to_string())?;
        for layer in bound {
            let record = properties
                .of(layer.occurrence)
                .map_err(|error| error.to_string())?;
            let applied = applied_size(&record, &layer.values);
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
        let record = document.index.pages[page];
        let id = open_pencil_fig::index::guid_string(document.index.records[record].guid);
        pages.push(json!({ "id": id, "layers": layers }));
    }
    Ok(json!({ "pages": pages }))
}

/// Every layer of every page as its record alone makes it, in tree order, the page first, before
/// any variable gives it a value; `null` for a record that makes no layer.
fn layers(file: &[u8]) -> Result<Json, String> {
    let document = Document::open(file).map_err(|error| error.to_string())?;
    let blobs = Blobs::read(&document).map_err(|error| error.to_string())?;
    let mut pages = Vec::new();
    for (page, record) in document.index.pages.iter().enumerate() {
        let Some(expansion) = document.expand_page(page) else {
            continue;
        };
        let properties = document
            .properties(&expansion)
            .map_err(|error| error.to_string())?;
        let layers = expansion
            .occurrences
            .keys()
            .map(|occurrence| Ok(to_json(&layer(&*properties.of(occurrence)?, &blobs))))
            .collect::<open_pencil_fig::Result<Vec<_>>>()
            .map_err(|error| error.to_string())?;
        let id = open_pencil_fig::index::guid_string(document.index.records[*record].guid);
        pages.push(json!({ "id": id, "layers": layers }));
    }
    Ok(json!({ "pages": pages }))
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
    // SAFETY: the caller passes back the slice `alloc` leaked.
    let file = unsafe { Box::from_raw(core::ptr::slice_from_raw_parts_mut(pointer, length)) };
    finish(bindings(&file))
}

/// Reads the layers the records of the `.fig` file the host wrote at `pointer` make. Returns the
/// length of the JSON at `result`, or -1 with `result` holding why.
///
/// # Safety
/// `pointer` and `length` must come from one `alloc` call, and the host must not use them after.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn read_layers(pointer: *mut u8, length: usize) -> i32 {
    // SAFETY: the caller passes back the slice `alloc` leaked.
    let file = unsafe { Box::from_raw(core::ptr::slice_from_raw_parts_mut(pointer, length)) };
    finish(layers(&file))
}

/// Reads the variables of the `.fig` file the host wrote at `pointer`. Returns the length of the
/// JSON at `result`, or -1 with `result` holding why the file could not be read.
///
/// # Safety
/// `pointer` and `length` must come from one `alloc` call, and the host must not use them after.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn read_variables(pointer: *mut u8, length: usize) -> i32 {
    // SAFETY: the caller passes back the slice `alloc` leaked.
    let file = unsafe { Box::from_raw(core::ptr::slice_from_raw_parts_mut(pointer, length)) };
    finish(read(&file))
}

/// The length of `result` after a failed `read_variables`.
#[unsafe(no_mangle)]
pub extern "C" fn result_length() -> usize {
    RESULT.with_borrow(String::len)
}
