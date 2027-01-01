//! Raw exports for WebAssembly hosts, with no binding generator: the host copies a file into
//! memory from `alloc`, opens it, and reads results as typed arrays or JSON over the module's
//! memory. One document and the last result of each kind are held at a time.

#![expect(
    clippy::cast_possible_truncation,
    clippy::cast_possible_wrap,
    reason = "the host reads counts as `i32`, with -1 for an error, and GUIDs as two `u32` halves; \
              counts stay far below 2^31 in a message under 4 GiB"
)]

use std::cell::RefCell;

use crate::Document;
use crate::expand::{Expansion, OccurrenceId, Step, Unresolved};
use crate::index::NONE;

#[derive(Default)]
struct State {
    document: Option<Document>,
    error: String,
    /// Per occurrence of the last expanded page: GUID session, GUID local, parent, flags.
    occurrences: Vec<u32>,
    unresolved: Unresolved,
    layers: u32,
    /// The last `properties` call's values, one JSON object per line.
    json: String,
}

thread_local! {
    static STATE: RefCell<State> = RefCell::new(State::default());
}

/// Bytes for the host to fill, then hand to `open`, which frees them.
#[unsafe(no_mangle)]
pub extern "C" fn alloc(length: usize) -> *mut u8 {
    Box::into_raw(vec![0u8; length].into_boxed_slice()).cast()
}

/// Opens the `.fig` file the host wrote at `pointer`. Returns the record count, or -1 with
/// `error` describing why it could not be read.
///
/// # Safety
/// `pointer` and `length` must come from one `alloc` call, and the host must not use them after.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn open(pointer: *mut u8, length: usize) -> i32 {
    // SAFETY: the caller passes back the slice `alloc` leaked.
    let file = unsafe { Box::from_raw(core::ptr::slice_from_raw_parts_mut(pointer, length)) };
    STATE.with_borrow_mut(|state| {
        *state = State::default();
        match Document::open(&file) {
            Ok(document) => {
                let count = document.index.records.len() as i32;
                state.document = Some(document);
                count
            }
            Err(error) => {
                state.error = error.to_string();
                -1
            }
        }
    })
}

#[unsafe(no_mangle)]
pub extern "C" fn error() -> *const u8 {
    STATE.with_borrow(|state| state.error.as_ptr())
}

#[unsafe(no_mangle)]
pub extern "C" fn error_length() -> usize {
    STATE.with_borrow(|state| state.error.len())
}

#[unsafe(no_mangle)]
pub extern "C" fn page_count() -> u32 {
    STATE.with_borrow(|state| {
        state
            .document
            .as_ref()
            .map_or(0, |document| document.index.pages.len() as u32)
    })
}

/// Half of a page's GUID: its session for `part` 0, its local id otherwise.
#[unsafe(no_mangle)]
pub extern "C" fn page_guid(page: u32, part: u32) -> u32 {
    STATE.with_borrow(|state| {
        let Some(document) = &state.document else {
            return NONE;
        };
        let Some(&record) = document.index.pages.get(page as usize) else {
            return NONE;
        };
        let guid = document.index.records[record].guid;
        if part == 0 {
            (guid >> 32) as u32
        } else {
            guid as u32
        }
    })
}

/// What an expansion starts from: a page by its position, or a component or an instance by
/// its GUID.
#[derive(Clone, Copy)]
enum Root {
    Page(u32),
    Record(u64),
}

impl Root {
    fn expand(self, document: &Document) -> Option<Expansion<'_>> {
        match self {
            Self::Page(page) => document.expand_page(page as usize),
            Self::Record(guid) => document.expand_record(guid),
        }
    }
}

/// Expands a page. Returns its occurrence count, or -1 for a page that does not exist.
#[unsafe(no_mangle)]
pub extern "C" fn expand_page(page: u32) -> i32 {
    expand(Root::Page(page))
}

/// Expands a component or an instance on its own, by its GUID's session and local id. Returns
/// its occurrence count, or -1 for a record that does not exist.
#[unsafe(no_mangle)]
pub extern "C" fn expand_record(session: u32, local: u32) -> i32 {
    expand(Root::Record(u64::from(session) << 32 | u64::from(local)))
}

fn expand(root: Root) -> i32 {
    STATE.with_borrow_mut(|state| {
        let Some(document) = &state.document else {
            return -1;
        };
        let Some(expansion) = root.expand(document) else {
            return -1;
        };
        let records = &document.index.records;
        let mut rows = Vec::with_capacity(expansion.occurrences.len() * 4);
        for occurrence in &expansion.occurrences {
            let guid = records[occurrence.record].guid;
            rows.extend([
                (guid >> 32) as u32,
                guid as u32,
                occurrence.parent.0,
                occurrence.flags.bits(),
            ]);
        }
        let count = expansion.occurrences.len() as i32;
        state.unresolved = expansion.unresolved;
        state.layers = expansion
            .steps
            .iter()
            .filter(|step| matches!(step, Step::Layer(_)))
            .count() as u32;
        state.occurrences = rows;
        count
    })
}

/// The last expansion's occurrences, four `u32`s each: the GUID's session and local id of the
/// record placed, the parent occurrence (`u32::MAX` at the root), and the flags.
#[unsafe(no_mangle)]
pub extern "C" fn occurrences() -> *const u32 {
    STATE.with_borrow(|state| state.occurrences.as_ptr())
}

/// How many layers the last expansion applied to its occurrences.
#[unsafe(no_mangle)]
pub extern "C" fn layers() -> u32 {
    STATE.with_borrow(|state| state.layers)
}

/// What the last expansion could not resolve, by `which`: unresolved property layers, derived
/// entries, structural layers, loops, missing components, swaps on non-instances, layers too deep.
#[unsafe(no_mangle)]
pub extern "C" fn unresolved(which: u32) -> u32 {
    STATE.with_borrow(|state| {
        let unresolved = &state.unresolved;
        match which {
            0 => unresolved.properties,
            1 => unresolved.derived,
            2 => unresolved.structural,
            3 => unresolved.loops,
            4 => unresolved.missing_components,
            5 => unresolved.swaps_on_non_instances,
            6 => unresolved.too_deep,
            _ => NONE,
        }
    })
}

/// Writes the field values of `count` occurrences of a page from `first` on as JSON, one object
/// per line, for `json` to read, bytes as arrays of numbers. Returns
/// how many it wrote, or -1 with `error` saying why.
#[unsafe(no_mangle)]
pub extern "C" fn properties(page: u32, first: u32, count: u32) -> i32 {
    write_properties(Root::Page(page), first, count)
}

/// `properties` for a component or an instance expanded on its own, by its GUID.
#[unsafe(no_mangle)]
pub extern "C" fn record_properties(session: u32, local: u32, first: u32, count: u32) -> i32 {
    write_properties(
        Root::Record(u64::from(session) << 32 | u64::from(local)),
        first,
        count,
    )
}

fn write_properties(root: Root, first: u32, count: u32) -> i32 {
    STATE.with_borrow_mut(|state| {
        let State {
            document,
            json,
            error,
            ..
        } = state;
        json.clear();
        let Some(document) = document else {
            *error = String::from("no document is open");
            return -1;
        };
        let Some(expansion) = root.expand(document) else {
            *error = match root {
                Root::Page(page) => format!("the document has no page {page}"),
                Root::Record(guid) => {
                    format!("the document has no record {}:{}", guid >> 32, guid as u32)
                }
            };
            return -1;
        };
        let records = document.records();
        let values = match records.properties(&expansion) {
            Ok(values) => values,
            Err(cause) => {
                *error = cause.to_string();
                return -1;
            }
        };
        let end = (first as usize)
            .saturating_add(count as usize)
            .min(expansion.occurrences.len());
        for occurrence in first as usize..end {
            match values.of(OccurrenceId::from(occurrence)) {
                Ok(value) => {
                    // A record holds only floats JSON can write, so this cannot fail.
                    json.push_str(&serde_json::to_string(&*value).unwrap_or_default());
                    json.push('\n');
                }
                Err(cause) => {
                    *error = cause.to_string();
                    return -1;
                }
            }
        }
        end.saturating_sub(first as usize) as i32
    })
}

#[unsafe(no_mangle)]
pub extern "C" fn json() -> *const u8 {
    STATE.with_borrow(|state| state.json.as_ptr())
}

#[unsafe(no_mangle)]
pub extern "C" fn json_length() -> usize {
    STATE.with_borrow(|state| state.json.len())
}
