# open-pencil-fig

Reads Figma `.fig` files without a design editor: the canvas inside the archive, an index over
its Kiwi records that leaves their fields encoded, pages with their component instances expanded
into the layers they show, and each layer's field values.

Records decode through serde into Rust types generated from Figma's Kiwi schema
(`open_pencil_fig::model`), and a layer's fields are a typed `NodeChange`, read through its
accessors (`fields.name()`, `fields.fill_paints()`): it keeps the few fields every record sets
inline and the rest as a sorted list of the ones it sets. Fields a rule does not need are skipped
in the bytes, never decoded.

It is the Rust counterpart of the reader in [OpenPencil](https://github.com/open-pencil/open-pencil),
an open-source design editor, whose tests compare the two on every page of their fixtures.

```rust,no_run
let file = std::fs::read("design.fig")?;
let document = open_pencil_fig::Document::open(&file)?;
let records = document.records();
for page in 0..document.index.pages.len() {
    let expansion = document.expand_page(page).expect("the page exists");
    let values = records.properties(&expansion)?;
    for layer in expansion.occurrences.keys() {
        let fields = values.of(layer)?;
        println!("{:?}", fields.name());
    }
}
# Ok::<(), Box<dyn std::error::Error>>(())
```

## Status

Expansion follows instances, swaps, component property assignments, and slot content, leaves out
an instance whose component would contain itself, and places each override on the layer it
addresses. A layer's fields are its component's under its own record, the values its component
properties bind, and the overrides its owners place, with instances' uniform scale, resize
constraints, saved sizes, and saved derived data applied in order. Each record is read as the
reader prepares it: references to library variables and styles name the records they resolve to,
and a record takes the fields of the styles it names, or shows detached from one Figma deleted.

Component loops are repaired across the document as Figma repairs them, deciding in saved order
which instance of a loop is left out.

The `exports` feature adds the raw functions a WebAssembly host calls; leave it off when
depending on the crate.

## License

MIT
