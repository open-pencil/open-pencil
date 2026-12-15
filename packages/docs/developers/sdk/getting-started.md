---
title: SDK Getting Started
description: Set up @open-pencil/vue with createEditor, provideEditor, and a canvas.
---

# SDK Getting Started

## Installation

```bash
bun add @open-pencil/core @open-pencil/scene-graph @open-pencil/vue @open-pencil/canvaskit
```

The SDK lives in the monorepo and is published as `@open-pencil/vue`. The current development version requires Vue `^3.5.41` and, when using its optional CanvasKit peer, `@open-pencil/canvaskit` of the same version as `@open-pencil/core`. Check the installed package's peer requirements when using an older release.

```ts
import { createEditor } from '@open-pencil/core'
import { provideEditor } from '@open-pencil/vue'
import { useCanvas } from '@open-pencil/vue/canvas/surface'
```

## Serve the engine's files

The canvas loads files at run time: CanvasKit's WebAssembly and the bundled fonts. With Vite, add the `openPencil()` plugin and they are served in development and emitted with the build:

```ts
// vite.config.ts
import vue from '@vitejs/plugin-vue'
import { defineConfig } from 'vite'
import { openPencil } from '@open-pencil/core/node/vite'

export default defineConfig({
  plugins: [vue(), openPencil()],
})
```

The plugin adds `@open-pencil/core/runtime-assets/install` to `index.html`, a module that imports each file as a Vite asset and tells Core where it is. An app that loads Core behind a gate of its own, or has no `index.html`, passes `openPencil({ inject: false })` and imports that module itself before Core loads anything.

With another bundler, serve these files and point Core at them before the canvas mounts:

| File | Comes from | Point Core at it with |
| --- | --- | --- |
| `canvaskit.wasm` | `@open-pencil/canvaskit/dist/` | `setCanvasKitLocator` from `@open-pencil/core/canvaskit` |
| Bundled fonts (`*.ttf`, `*.woff2`) | `@open-pencil/core/assets/` | `fontManager.setBundledFontLocator` from `@open-pencil/core/text` |

Without a locator, Core requests each file from the site root, such as `/canvaskit.wasm`. When a file is missing there, the error names it and the locator to set.

### Fonts

Text draws in the fonts of the user's system where the browser lets Core read them, in Core's bundled fonts, and in web fonts from Google Fonts, Fontsource, Bunny Fonts, and Fontshare. In a page, Core asks those providers only through a fetch you pass to `fontManager.setWebFontFetch`; without one it downloads nothing.

Downloaded fonts last only as long as the page unless you give Core somewhere to keep them. `createIndexedDBFontStore` keeps them in the page's IndexedDB, so a face downloads once, whatever text it draws:

```ts twoslash
// @module: esnext
// @moduleResolution: bundler
// ---cut---
import { createIndexedDBFontStore, fontManager } from '@open-pencil/core/text'

const fonts = createIndexedDBFontStore()
fontManager.setWebFontStore(fonts)

// What it holds, for a settings page, and a way to empty it.
const { files, bytes } = await fonts.usage()
await fonts.clear()
```

A browser may still remove the page's storage when the disk runs low. `navigator.storage.persist()` asks it not to; call it from something the user does, such as a settings button, since Firefox asks the user first.

A store is anything with `getItem`, `setItem`, `getItemRaw`, and `setItemRaw`, so an [unstorage](https://unstorage.unjs.io) instance on any driver serves too. Core keeps its entries under keys that start with `fonts:`, so the store can hold your app's own entries as well.

## Mental model

There are three layers:

1. `@open-pencil/core` — framework-agnostic editor engine
2. `@open-pencil/vue` — Vue composables and headless primitives
3. your app — styling, routing, file flows, product-specific UI

## Minimal setup

### 1. Create an editor

```ts twoslash
// @module: esnext
// @moduleResolution: bundler
// ---cut---
import { reactive } from 'vue'
import { createDefaultEditorState, createEditor } from '@open-pencil/core'
import { SceneGraph } from '@open-pencil/scene-graph'

const graph = new SceneGraph()
const page = graph.getPages()[0]
if (!page) throw new Error('Expected an initial page')

const editor = createEditor({
  graph,
  state: reactive(createDefaultEditorState(page.id)),
})
```

Core state is framework-neutral; passing reactive state lets Vue controls observe editor changes. The canvas tells the editor its size as it draws, which zooming to fit and centring use; an editor with no canvas, such as one in a script, can pass `getViewportSize` instead.

Icons come from Iconify by default. To serve them from elsewhere, such as a bundled or self-hosted set, pass an `IconProvider` from `@open-pencil/core/icons` as `icons`; the editor's commands, its icon picker, and its AI tools all use it.

### 2. Provide it to Vue

```vue
<script setup lang="ts">
import { provideEditor } from '@open-pencil/vue'

import type { Editor } from '@open-pencil/core'

const props = defineProps<{
  editor: Editor
}>()

provideEditor(props.editor)
</script>

<template>
  <slot />
</template>
```

You can think of this as the provider layer for the editor tree. The docs prefer `provideEditor()` directly because that is the current real API surface.

### 3. Attach a canvas

```vue
<script setup lang="ts">
import { ref } from 'vue'

import { useCanvas } from '@open-pencil/vue/canvas/surface'
import { useEditor } from '@open-pencil/vue'

const canvasRef = ref<HTMLCanvasElement | null>(null)
const editor = useEditor()

useCanvas(canvasRef, editor)
</script>

<template>
  <canvas ref="canvasRef" class="size-full" />
</template>
```

## Using composables

Once the editor is provided, child components can read selection and issue commands:

```ts
import { useEditorCommands } from '@open-pencil/vue/editor/commands'
import { useSelectionState } from '@open-pencil/vue/editor/selection-state'

const selection = useSelectionState()
const commands = useEditorCommands()
```

## Basic example

```vue
<script setup lang="ts">
import { ref } from 'vue'

import { useCanvas } from '@open-pencil/vue/canvas/surface'
import { useEditor } from '@open-pencil/vue'
import { useSelectionState } from '@open-pencil/vue/editor/selection-state'

const canvasRef = ref<HTMLCanvasElement | null>(null)
const editor = useEditor()
const { selectedCount } = useSelectionState()

useCanvas(canvasRef, editor, {
  onReady: () => {
    console.log('Canvas ready')
  },
})
</script>

<template>
  <div class="grid h-full grid-rows-[1fr_auto]">
    <canvas ref="canvasRef" class="size-full" />
    <div class="border-t px-3 py-2 text-xs text-muted">
      Selected: {{ selectedCount }}
    </div>
  </div>
</template>
```

## Migrating from v0.14.0

These changes describe the current development version; use them when upgrading beyond v0.14.0.

- **Scene Graph overrides:** replace `SceneNode.overrides` records with `instanceOverrides`, whose `self` and `descendants` maps distinguish instance-level and descendant overrides. Use the public override helpers from `@open-pencil/scene-graph` rather than treating this as a simple field rename.
- **Derived geometry:** rename `figmaDerivedLayout` to `derivedLayout`, `figmaDerivedTextGlyphs` to `derivedTextGlyphs`, and the exported `FigmaDerivedTextGlyph` type to `DerivedTextGlyph`.
- **Binding providers:** implement `getBindingId()` and handle `unresolved`. For `edit-variable`, replace `setValue()` with `prepareEdit()`, which captures the edit key, value, setter, and restoration callback. See [BindableValue](./api/components/bindable-value).
- **Translations:** read messages with `useMessages(namespace)`, where a namespace is named by its catalog's path, such as `'settings'` or `'cloud/portal'`, and locale state with `useLocale()`. `useI18n()`, the `use*Messages()` composables, and the per-catalog stores such as `panelMessages` are removed; outside components use `messageStores`. Messages of the pickers, libraries, and behaviours left `panels` for `panels/pickers`, `panels/libraries`, and `panels/behaviours`. See [useMessages](./api/composables/use-messages).
- **CanvasKit:** use `PathBuilder` for mutable construction and retain the returned paths from immutable `Path` operations instead of expecting in-place mutation.
- **Custom tools:** use native Valibot `input` schemas and execution metadata instead of `params`, `ParamDef`, or `paramToZod()`. Programmatic MCP integrations use MCP SDK v2 server/client types; see [MCP](../mcp-server).

## Next steps

- [Architecture](./architecture)
- [API Reference](./api/)
- [useEditor](./api/composables/use-editor)
- [useCanvas](./api/composables/use-canvas)
- [useMessages](./api/composables/use-messages)
