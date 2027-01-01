//! Opens one page as the `timing` example does, built as a WebAssembly module that reports each
//! step's time and memory to its host (`tools/dev/fig-page-load/src/wasm/`).
#![cfg(target_arch = "wasm32")]
#![expect(
    clippy::unwrap_used,
    reason = "a profiling tool run by hand, which stops on a bad file"
)]

mod steps;

use std::alloc::{GlobalAlloc, Layout, System};
use std::sync::atomic::{AtomicUsize, Ordering::Relaxed};

use open_pencil_fig::Document;
use steps::{Host, Options};

/// The system allocator, counting the bytes in use and the most there were.
struct Counting;
static LIVE: AtomicUsize = AtomicUsize::new(0);
static PEAK: AtomicUsize = AtomicUsize::new(0);

fn grown(by: usize) {
    let live = LIVE.load(Relaxed) + by;
    LIVE.store(live, Relaxed);
    if live > PEAK.load(Relaxed) {
        PEAK.store(live, Relaxed);
    }
}

// SAFETY: every call goes to the system allocator unchanged.
unsafe impl GlobalAlloc for Counting {
    unsafe fn alloc(&self, layout: Layout) -> *mut u8 {
        grown(layout.size());
        // SAFETY: as the caller promises.
        unsafe { System.alloc(layout) }
    }
    unsafe fn alloc_zeroed(&self, layout: Layout) -> *mut u8 {
        grown(layout.size());
        // SAFETY: as the caller promises.
        unsafe { System.alloc_zeroed(layout) }
    }
    unsafe fn dealloc(&self, at: *mut u8, layout: Layout) {
        LIVE.store(LIVE.load(Relaxed) - layout.size(), Relaxed);
        // SAFETY: as the caller promises.
        unsafe { System.dealloc(at, layout) }
    }
    unsafe fn realloc(&self, at: *mut u8, layout: Layout, size: usize) -> *mut u8 {
        LIVE.store(LIVE.load(Relaxed) - layout.size(), Relaxed);
        grown(size);
        // SAFETY: as the caller promises.
        unsafe { System.realloc(at, layout, size) }
    }
}

#[global_allocator]
static ALLOCATOR: Counting = Counting;

#[link(wasm_import_module = "host")]
unsafe extern "C" {
    fn now() -> f64;
    /// Takes a step's name and value, the bytes in use, and the most there were.
    fn take(piece: *const u8, length: usize);
    fn report(name: *const u8, length: usize, value: f64, live: f64, peak: f64);
}

struct Browser;

impl Host for Browser {
    fn now(&self) -> f64 {
        // SAFETY: the host's clock takes nothing.
        unsafe { now() }
    }

    fn report(&self, name: &str, value: f64) {
        let bytes = |count: &AtomicUsize| f64::from(u32::try_from(count.load(Relaxed)).unwrap());
        // SAFETY: the host reads the name before it returns.
        unsafe { report(name.as_ptr(), name.len(), value, bytes(&LIVE), bytes(&PEAK)) }
    }

    fn take(&self, piece: &[u8]) {
        // SAFETY: the host copies the piece before it returns.
        unsafe { take(piece.as_ptr(), piece.len()) }
    }
}

/// Bytes for the host to fill, then hand to `run`, which frees them.
#[unsafe(no_mangle)]
pub extern "C" fn alloc(length: usize) -> *mut u8 {
    Box::into_raw(vec![0u8; length].into_boxed_slice()).cast()
}

/// Opens the document at `pointer` and reads one of its pages.
///
/// # Safety
/// `pointer` and `length` must come from one `alloc` call, and the host must not use them after.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn run(
    pointer: *mut u8,
    length: usize,
    page: usize,
    check: bool,
    keep: bool,
    packed: usize,
) {
    // SAFETY: as the caller promises.
    let file = unsafe { Box::from_raw(core::ptr::slice_from_raw_parts_mut(pointer, length)) };
    let document = Browser.timed("open", || Document::open(&file).unwrap());
    drop(file);
    steps::read(
        &Browser,
        &document,
        Options {
            page,
            check,
            keep,
            packed,
        },
    );
    drop(document);
    Browser.report("freed", 0.0);
}
