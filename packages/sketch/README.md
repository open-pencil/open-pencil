# @open-pencil/sketch

Sketch `.sketch` document reader and SceneGraph adapter.

This package reads `.sketch` archives in file format 121 and later, through the types Sketch publishes as `@sketch-hq/sketch-file-format-ts` plus the fields Sketch 2025 changes, and builds an editable `@open-pencil/scene-graph` document from them: layers, symbols as components and their instances with overrides, symbols copied from libraries, shared layer and text styles, and swatches as colour variables. A Sketch 2025 stack, and a group or symbol using Smart Layout, becomes auto layout where auto layout puts its layers exactly where Sketch does, and keeps them where Sketch saved them otherwise. It does not depend on `@open-pencil/core`, which registers the reader as a document format and the fonts a file embeds.

```ts
import { parseSketchFile } from '@open-pencil/sketch'

const { graph, skipped } = parseSketchFile(bytes)
```

`readSketchClipboard` reads the layers Sketch copies to the macOS clipboard, under its own pasteboard type `SKETCH_PASTEBOARD_TYPE`, into the same contents `buildSketchGraph` builds from; the desktop app reads that type, which browsers never show a page.

`skipped` counts what the reader leaves out, such as overrides that name layers their symbol no longer has and stacks or Smart Layout that auto layout cannot match. `overriddenTexts` lists the text an override changed and every copy of it, which Sketch measures again: Core measures it and lays out the auto layout around it. Files saved before file format 121 throw a `SketchFileError` asking for the file to be saved again in a current Sketch.
