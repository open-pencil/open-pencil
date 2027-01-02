# open-pencil

The Rust crates of [OpenPencil](https://github.com/open-pencil/open-pencil), an open-source
design editor, in one place.

| Module | Crate | What it does |
| --- | --- | --- |
| `open_pencil::fig` | [`open-pencil-fig`](https://crates.io/crates/open-pencil-fig) | Reads Figma `.fig` files: the archive, its records, and pages with their instances expanded. |
| `open_pencil::scene_graph` | [`open-pencil-scene-graph`](https://crates.io/crates/open-pencil-scene-graph) | Reads a `.fig` document's variables, resolves them, and gives layers the values they bind. |

Depend on the crate a module re-exports to take only that part.

```rust,no_run
use open_pencil::fig::Document;
use open_pencil::scene_graph::{Variables, bindings};

let file = std::fs::read("design.fig")?;
let document = Document::open(&file)?;
let (variables, _diagnostics) = Variables::read(&document)?;
let records = document.records();
let blobs = document.blobs()?;
for page in 0..document.index.pages.len() {
    let expansion = document.expand_page(page).expect("the page exists");
    let properties = records.properties(&expansion)?;
    for layer in bindings::bound_values(&properties, &variables, &blobs)? {
        let mut fields = (*properties.of(layer.occurrence)?).clone();
        bindings::apply(&mut fields, layer.shown());
        println!("{:?}", fields.name());
    }
}
# Ok::<(), Box<dyn std::error::Error>>(())
```

## License

MIT
