//! The steps that open one page of a document as the scene graph's layers, which each timing
//! example runs on its own host.

use std::fmt::Debug;
use std::hash::{DefaultHasher, Hasher};
use std::io::{self, Write};

use open_pencil_fig::Document;
use open_pencil_scene_graph::bindings::bound_values;
use open_pencil_scene_graph::convert::{Layer, bind_page, occurrence_layer};
use open_pencil_scene_graph::packed::Packer;
use open_pencil_scene_graph::tree::Tree;
use open_pencil_scene_graph::variables::Variables;
use serde::{Serialize, Serializer};

/// Where the steps run.
pub trait Host {
    /// Milliseconds since some moment.
    fn now(&self) -> f64;
    /// Takes a step's milliseconds, or a count.
    fn report(&self, name: &str, value: f64);
    /// Takes a piece of the page's packed layers.
    fn take(&self, _piece: &[u8]) {}

    fn timed<T>(&self, step: &str, run: impl FnOnce() -> T) -> T {
        let start = self.now();
        let value = run();
        self.report(step, self.now() - start);
        value
    }
}

#[derive(Debug, Clone, Copy)]
pub struct Options {
    /// The page's position in saved order.
    pub page: usize,
    /// Adds a digest of what the steps gave and its length as JSON, to tell whether a change kept
    /// it. Rotations can differ in their last digit between platforms, and so can the digest of
    /// the layers.
    pub check: bool,
    /// Keeps every layer to the end, rather than free each part's once it is converted.
    pub keep: bool,
    /// Packs the layers for the host, in pieces of this many; none where it is 0.
    pub packed: usize,
}

/// Hashes and counts what is written, so a digest needs no text in memory.
struct Digest {
    hasher: DefaultHasher,
    length: u32,
}

impl Write for Digest {
    fn write(&mut self, bytes: &[u8]) -> io::Result<usize> {
        self.hasher.write(bytes);
        self.length += u32::try_from(bytes.len()).map_err(io::Error::other)?;
        Ok(bytes.len())
    }

    fn flush(&mut self) -> io::Result<()> {
        Ok(())
    }
}

/// Digests a value as it serializes, which how the crate keeps it in memory does not change.
fn digest(host: &impl Host, name: &str, value: &impl Serialize) {
    let mut digest = Digest {
        hasher: DefaultHasher::new(),
        length: 0,
    };
    serde_json::to_writer(&mut digest, value).unwrap();
    let name = format!("{name} {:x}", digest.hasher.finish());
    host.report(&name, digest.length.into());
}

/// A value with no serialized form of its own, as it prints.
struct Printed<T>(T);

impl<T: Debug> Serialize for Printed<T> {
    fn serialize<S: Serializer>(&self, serializer: S) -> Result<S::Ok, S::Error> {
        serializer.collect_str(&format_args!("{:?}", self.0))
    }
}

/// Reads a page with the components it uses, reporting each step.
pub fn read(host: &impl Host, document: &Document, options: Options) {
    let start = host.now();
    let (variables, _) = host.timed("variables", || Variables::read(document).unwrap());
    let blobs = host.timed("blobs", || document.blobs().unwrap());
    let records = document.records();
    let tree = host.timed("tree", || {
        let tree = Tree::open(&records).unwrap();
        tree.load_page(options.page).unwrap()
    });
    let layer_records = host.timed("geometry", || tree.records().unwrap());
    // Part by part, as a host that takes each part's layers before the next would read them.
    let mut kept: Vec<Vec<Option<Layer>>> = Vec::new();
    let (mut binding, mut converting, mut converted) = (0.0, 0.0, 0);
    let mut packer = Packer::new();
    let (mut packing, mut packed) = (0.0, 0);
    for part in layer_records.parts() {
        let started = host.now();
        let bound = bound_values(part, &variables, &blobs).unwrap();
        let bound_at = host.now();
        let occurrences = part.expansion().occurrences.keys();
        let mut layers: typed_index_collections::TiVec<_, _> = occurrences
            .map(|at| occurrence_layer(part, at, &blobs).unwrap())
            .collect();
        bind_page(part.expansion(), &mut layers, &bound);
        converted += layers.iter().flatten().count();
        let converted_at = host.now();
        if options.packed > 0 {
            for layers in layers.raw.chunks(options.packed) {
                for layer in layers.iter().flatten() {
                    packer.row(layer).unwrap();
                }
                let piece = packer.take().unwrap();
                packed += piece.len();
                host.take(&piece);
            }
        }
        packing += host.now() - converted_at;
        if options.keep {
            kept.push(layers.into());
        }
        binding += bound_at - started;
        converting += converted_at - bound_at;
    }
    host.report("bound values", binding);
    host.report("convert", converting);
    host.report("pack", packing);
    let details = host.timed("details", || layer_records.details(&variables).unwrap());
    let mut packed_rows = 0;
    if options.packed > 0 {
        host.timed("pack tree", || {
            let mut rows = details.rows(&tree).peekable();
            while rows.peek().is_some() {
                for row in rows.by_ref().take(options.packed) {
                    packer.row(&row).unwrap();
                }
                let piece = packer.take().unwrap();
                packed_rows += piece.len();
                host.take(&piece);
            }
        });
    }
    host.report("total", host.now() - start);
    let count = |count: usize| f64::from(u32::try_from(count).unwrap());
    host.report("layers", count(tree.layers().len()));
    host.report("converted", count(converted));
    host.report("packed bytes", count(packed));
    host.report("packed tree bytes", count(packed_rows));
    if options.check {
        let changed: Vec<_> = tree.ids().map(|at| details.overrides.get(&at)).collect();
        if options.keep {
            digest(host, "layers", &kept);
        }
        digest(host, "links", &details.links.raw);
        digest(host, "overrides", &Printed(changed));
        digest(host, "sources", &Printed(&details.sources));
    }
}
