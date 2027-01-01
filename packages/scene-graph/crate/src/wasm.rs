//! Raw exports for WebAssembly hosts, with no binding generator: the host copies a `.fig` file
//! into memory from `alloc` and reads back JSON in the shape of the TypeScript scene graph, as
//! `packages/fig/tests/crate/` compares it with the TypeScript reader's.

#![expect(
    clippy::cast_possible_truncation,
    clippy::cast_possible_wrap,
    reason = "the host reads lengths as `i32`, with -1 for an error; JSON for one document \
              stays far below 2^31 bytes"
)]

mod bindings;
mod pages;
mod trees;
mod variables;

use std::cell::RefCell;
use std::error::Error;

use open_pencil_fig::Document;
use serde_json::to_string;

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

/// Keeps the JSON `read` gives for the document at `pointer` in `RESULT`. Returns its length, or
/// -1 with `RESULT` holding why there is none.
///
/// # Safety
/// `pointer` and `length` must come from one `alloc` call, and the host must not use them after.
unsafe fn respond(
    pointer: *mut u8,
    length: usize,
    read: impl FnOnce(&Document) -> Result<String, Box<dyn Error>>,
) -> i32 {
    // SAFETY: the caller passes back what `alloc` gave.
    let file = unsafe { taken(pointer, length) };
    let json = Document::open(&file)
        .map_err(Into::into)
        .and_then(|document| read(&document));
    let (text, status) = match json {
        Ok(text) => {
            let length = text.len() as i32;
            (text, length)
        }
        Err(error) => (error.to_string(), -1),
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
    unsafe {
        respond(pointer, length, |document| {
            Ok(to_string(&bindings::read(document)?)?)
        })
    }
}

/// Reads the layers the records of the `.fig` file the host wrote at `pointer` make. Returns the
/// length of the JSON at `result`, or -1 with `result` holding why.
///
/// # Safety
/// `pointer` and `length` must come from one `alloc` call, and the host must not use them after.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn read_layers(pointer: *mut u8, length: usize) -> i32 {
    // SAFETY: the caller passes back what `alloc` gave.
    unsafe {
        respond(pointer, length, |document| {
            Ok(to_string(&pages::layers(document)?)?)
        })
    }
}

/// Reads the layers the `.fig` file the host wrote at `pointer` opens as, with the values their
/// bindings give them. Returns the length of the JSON at `result`, or -1 with `result` holding why.
///
/// # Safety
/// `pointer` and `length` must come from one `alloc` call, and the host must not use them after.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn read_bound_layers(pointer: *mut u8, length: usize) -> i32 {
    // SAFETY: the caller passes back what `alloc` gave.
    unsafe {
        respond(pointer, length, |document| {
            Ok(to_string(&pages::bound_layers(document)?)?)
        })
    }
}

/// Reads the tree of layers the `.fig` file the host wrote at `pointer` opens as. Returns the
/// length of the JSON at `result`, or -1 with `result` holding why.
///
/// # Safety
/// `pointer` and `length` must come from one `alloc` call, and the host must not use them after.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn read_trees(pointer: *mut u8, length: usize) -> i32 {
    // SAFETY: the caller passes back what `alloc` gave.
    unsafe {
        respond(pointer, length, |document| {
            Ok(to_string(&trees::read(&document.records())?)?)
        })
    }
}

/// Reads the variables of the `.fig` file the host wrote at `pointer`. Returns the length of the
/// JSON at `result`, or -1 with `result` holding why the file could not be read.
///
/// # Safety
/// `pointer` and `length` must come from one `alloc` call, and the host must not use them after.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn read_variables(pointer: *mut u8, length: usize) -> i32 {
    // SAFETY: the caller passes back what `alloc` gave.
    unsafe {
        respond(pointer, length, |document| {
            Ok(to_string(&variables::read(document)?)?)
        })
    }
}

/// The length of `result` after a failed `read_variables`.
#[unsafe(no_mangle)]
pub extern "C" fn result_length() -> usize {
    RESULT.with_borrow(String::len)
}
