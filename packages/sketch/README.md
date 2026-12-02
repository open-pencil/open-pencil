# @open-pencil/sketch

Sketch `.sketch` document reader and SceneGraph adapter.

This package reads `.sketch` archives in file format 121 and later, through the types Sketch publishes as `@sketch-hq/sketch-file-format-ts` plus the fields Sketch 2025 changes, and builds an editable `@open-pencil/scene-graph` document from them: layers, symbols as components and their instances with overrides, symbols copied from libraries, shared layer and text styles, and swatches as colour variables. It does not depend on `@open-pencil/core`, which registers the reader as a document format and the fonts a file embeds.

```ts
import { parseSketchFile } from '@open-pencil/sketch'

const { graph, skipped } = parseSketchFile(bytes)
```

`skipped` counts what the reader leaves out, such as overrides that name layers their symbol no longer has. Files saved before file format 121 throw a `SketchFileError` asking for the file to be saved again in a current Sketch.
