//! Opens one page of a file as the scene graph's layers, timing each step, for profiling the
//! crate (for example with `samply record`). It ends with digests of what the steps gave, to
//! tell whether a change kept it. `bun run benchmark:fig-wasm` does the same in a browser.
//!
//! usage: cargo run --release --example timing -- <file.fig> [page]
#![expect(
    clippy::unwrap_used,
    clippy::expect_used,
    clippy::print_stdout,
    reason = "a profiling tool run by hand, which stops on a bad file and prints its timings"
)]

mod steps;

use std::time::Instant;

use open_pencil_fig::Document;
use steps::{Host, Options};

struct Terminal(Instant);

impl Host for Terminal {
    fn now(&self) -> f64 {
        self.0.elapsed().as_secs_f64() * 1e3
    }

    fn report(&self, name: &str, value: f64) {
        println!("{name:<28} {value:10.1}");
    }
}

fn main() {
    let mut args = std::env::args().skip(1);
    let path = args.next().expect("a .fig file");
    let page = args.next().map_or(0, |page| page.parse().unwrap());
    let file = std::fs::read(&path).unwrap();
    let host = Terminal(Instant::now());
    let document = host.timed("open", || Document::open(&file).unwrap());
    drop(file);
    let options = Options {
        page,
        check: true,
        keep: true,
        packed: 1000,
    };
    steps::read(&host, &document, options);
}
