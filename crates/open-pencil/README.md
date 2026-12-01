# open-pencil

The Rust crates of [OpenPencil](https://github.com/open-pencil/open-pencil), an open-source
design editor, in one place.

| Module | Crate | What it does |
| --- | --- | --- |
| `open_pencil::fig` | [`open-pencil-fig`](https://crates.io/crates/open-pencil-fig) | Reads Figma `.fig` files: the archive, its records, and pages with their instances expanded. |
| `open_pencil::scene_graph` | [`open-pencil-scene-graph`](https://crates.io/crates/open-pencil-scene-graph) | Reads a `.fig` document's variables, resolves them, and gives layers the values they bind. |

Depend on the crate a module re-exports to take only that part.

## License

MIT
