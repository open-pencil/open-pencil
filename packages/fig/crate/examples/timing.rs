//! Reads every field of every layer of a file natively, timing each phase, for profiling the
//! crate (for example with `samply record`). It also counts how many entry layers repeat.
//!
//! usage: cargo run --release --example timing -- <file.fig> [repeat]
#![expect(
    clippy::unwrap_used,
    clippy::expect_used,
    clippy::print_stdout,
    reason = "a profiling tool run by hand, which stops on a bad file and prints its timings"
)]

use std::time::Instant;

fn main() {
    let mut args = std::env::args().skip(1);
    let path = args.next().expect("a .fig file");
    let repeat: usize = args.next().map_or(1, |n| n.parse().unwrap());
    let file = std::fs::read(&path).unwrap();
    let start = Instant::now();
    let doc = open_pencil_fig::Document::open(&file).unwrap();
    println!(
        "open {:?}, {} records",
        start.elapsed(),
        doc.index.records.len()
    );
    {
        use open_pencil_fig::expand::{Source, Step};
        let (mut layers, mut distinct_total) = (0usize, 0usize);
        let mut everywhere = std::collections::HashSet::new();
        for page in 0..doc.index.pages.len() {
            let exp = doc.expand_page(page).unwrap();
            let mut seen = std::collections::HashSet::new();
            for step in &exp.steps {
                if let Step::Layer(l) = step {
                    let key = match l.source {
                        Source::Record(r) => (0u8, r.0, l.only),
                        Source::Override(r) => (1, r, l.only),
                        Source::Derived(r) => (2, r, l.only),
                        _ => continue,
                    };
                    layers += 1;
                    seen.insert(key);
                    everywhere.insert(key);
                }
            }
            distinct_total += seen.len();
        }
        println!(
            "entry layers {layers}, distinct per page {distinct_total}, distinct in file {}",
            everywhere.len()
        );
    }
    for _ in 0..repeat {
        let records = doc.records();
        let (mut expand, mut prepare, mut fields) = (0.0, 0.0, 0.0);
        let mut layers = 0usize;
        let mut bytes = 0usize;
        for page in 0..doc.index.pages.len() {
            let at = Instant::now();
            let exp = doc.expand_page(page).unwrap();
            expand += at.elapsed().as_secs_f64();
            let at = Instant::now();
            let props = records.properties(&exp).unwrap();
            prepare += at.elapsed().as_secs_f64();
            let at = Instant::now();
            for o in exp.occurrences.keys() {
                let p = props.of(o).unwrap();
                bytes += size_of_val(&p);
                std::hint::black_box(p);
            }
            fields += at.elapsed().as_secs_f64();
            layers += exp.occurrences.len();
        }
        println!(
            "pages {} layers {layers}: expand {expand:.3}s, geometry {prepare:.3}s, fields {fields:.3}s ({bytes} B)",
            doc.index.pages.len()
        );
    }
}
