# open-pencil-scene-graph

OpenPencil's scene graph semantics over the `.fig` documents
[`open-pencil-fig`](https://crates.io/crates/open-pencil-fig) reads: the variable collections and
variables a document defines, their values in each mode, resolving a variable through aliases,
composed colors, and formulas, the values a page's layers take from the variables they bind, the
fields of the layer each record makes, and the tree of layers the document's pages open as.

It is the Rust counterpart of the scene graph in
[OpenPencil](https://github.com/open-pencil/open-pencil), an open-source design editor, whose
tests compare the two on every document of their fixtures.

```rust,no_run
use open_pencil_scene_graph::{Variables, bindings};

let file = std::fs::read("design.fig")?;
let document = open_pencil_fig::Document::open(&file)?;
let (variables, _diagnostics) = Variables::read(&document)?;
for variable in variables.variables() {
    println!("{} = {:?}", variable.name, variables.resolve(&variable.id, None));
}

let expansion = document.expand_page(0).expect("the document has a page");
let records = document.records();
let blobs = document.blobs()?;
let properties = records.properties(&expansion)?;
for layer in bindings::bound_values(&properties, &variables, &blobs)? {
    let mut fields = (*properties.of(layer.occurrence)?).clone();
    bindings::apply(&mut fields, layer.shown());
    println!("{:?}", fields.name());
}
# Ok::<(), Box<dyn std::error::Error>>(())
```

## Status

Variables read as the editor reads them on load, including library variables a document only
references, and resolve as its scene graph resolves them. Bindings cover the document passes the
editor runs after loading: layout numbers, text styles, paints, effects, and the other values a
layer binds, with instance overrides and saved sizes applied.

`convert::layer` gives a record's layer fields as the editor's scene graph names them. It leaves out
what needs the layers around it, such as an instance's recorded overrides.
`convert::occurrence_layer` gives the layer one occurrence of a page makes, its outlines included:
an outline names the document blob its path commands are in, with the transform that takes them to
the layer. `convert::bind_page` then shows the values `bindings::bound_values` found on a page's
layers. A frame that takes another size moves the layers in it by their constraints, and groups fit
around theirs; a boolean whose operands change shape takes the box around them, since only a
renderer can measure its result, and a rotated, skewed, or flipped one keeps the box it has.

`tree::Tree` opens a document's pages one at a time, each with the components it uses, and gives
every layer its id, its parent, its children, the component it shows, and the component properties
it defines, binds, and assigns. `LayerRecords::details` lists the fields each instance changes from its
component, on itself and on the layers inside it; the value of each is what the layer shows. `Tree::records`
holds the records the layers are converted from, which `LayerRecords::page` gives the other steps,
so that each is read once.

The `exports` feature adds the raw functions a WebAssembly host calls; leave it off when
depending on the crate.

## License

MIT
