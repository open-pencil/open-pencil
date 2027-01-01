//! Opens one page of a file as the scene graph's layers, timing each step, for profiling the
//! crate (for example with `samply record`). It ends with a digest of what the steps gave, to
//! tell whether a change kept it.
//!
//! usage: cargo run --release --example timing -- <file.fig> [page]
#![expect(
    clippy::unwrap_used,
    clippy::expect_used,
    clippy::print_stdout,
    reason = "a profiling tool run by hand, which stops on a bad file and prints its timings"
)]

use std::fmt::{self, Write};
use std::hash::{DefaultHasher, Hasher};
use std::time::Instant;

use open_pencil_fig::Document;
use open_pencil_scene_graph::bindings::bound_values;
use open_pencil_scene_graph::convert::{bind_page, occurrence_layer};
use open_pencil_scene_graph::tree::Tree;
use open_pencil_scene_graph::variables::Variables;

/// Hashes what is written, so a digest needs no text in memory.
struct Digest(DefaultHasher);

impl Write for Digest {
    fn write_str(&mut self, text: &str) -> fmt::Result {
        self.0.write(text.as_bytes());
        Ok(())
    }
}

fn digest(value: impl fmt::Debug) -> u64 {
    let mut digest = Digest(DefaultHasher::new());
    write!(digest, "{value:?}").unwrap();
    digest.0.finish()
}

fn timed<T>(step: &str, run: impl FnOnce() -> T) -> T {
    let start = Instant::now();
    let value = run();
    println!("{step:>12} {:8.1} ms", start.elapsed().as_secs_f64() * 1e3);
    value
}

fn main() {
    let mut args = std::env::args().skip(1);
    let path = args.next().expect("a .fig file");
    let page: usize = args.next().map_or(0, |page| page.parse().unwrap());
    let file = std::fs::read(&path).unwrap();
    let document = timed("open", || Document::open(&file).unwrap());
    drop(file);
    let start = Instant::now();
    let (variables, _) = timed("variables", || Variables::read(&document).unwrap());
    let blobs = timed("blobs", || document.blobs().unwrap());
    let records = document.records();
    let tree = timed("tree", || {
        Tree::open(&records).unwrap().load_page(page).unwrap()
    });
    let layer_records = timed("geometry", || tree.records().unwrap());
    let properties = layer_records.page(document.index.pages[page]).unwrap();
    let bound = timed("bound values", || {
        bound_values(properties, &variables).unwrap()
    });
    let mut layers: typed_index_collections::TiVec<_, _> = timed("convert", || {
        let occurrences = properties.expansion().occurrences.keys();
        occurrences
            .map(|at| occurrence_layer(properties, at, &blobs).unwrap())
            .collect()
    });
    timed("bind", || {
        bind_page(properties.expansion(), &mut layers, &bound);
    });
    let details = timed("details", || layer_records.details(&variables).unwrap());
    println!(
        "{:>12} {:8.1} ms",
        "total",
        start.elapsed().as_secs_f64() * 1e3
    );
    let changed: Vec<_> = tree.ids().map(|at| details.overrides.get(&at)).collect();
    println!(
        "{} layers, digests {:x} {:x} {:x} {:x}",
        tree.layers().len(),
        digest(&layers),
        digest(&details.links),
        digest(&changed),
        digest(&details.sources)
    );
}
