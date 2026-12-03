# @open-pencil/comark

Renders an [OpenPencil](https://openpencil.dev) spec outside the editor, on [Comark](https://comark.dev)'s Vue renderer: its Markdown with the values its `:token`s show, its `::tokens` tables, and its `::instance` blocks as the editor drew them.

A spec's Markdown names variables and components that only its document knows, so the editor exports a **spec bundle** with them: in the Design panel's **Export** section, choose **Spec bundle** to save a `.spec.json` file.

```vue
<script setup lang="ts">
import { readSpecBundle } from '@open-pencil/comark'
import { defineSpecComponent } from '@open-pencil/comark/vue'

import text from './checkout.spec.json?raw'

const read = readSpecBundle(text)
if (!read.ok) throw new Error(read.error)
const Spec = defineSpecComponent(read.bundle)
</script>

<template>
  <Suspense><Spec :value="read.bundle.markdown" /></Suspense>
</template>
```

`defineSpecComponent` is Comark's `defineMarkdownComponent` with the parser plugins a spec is written with and the bundle's elements, so it works wherever `@comark/vue` does: VitePress, Nuxt Content, or a plain Vue app. Pass `components` to render the rest of the Markdown with your own elements, or use `specElements(bundle)` with your own Comark component.

The rendered parts carry classes for a page's styles: `op-spec-token` and `op-spec-swatch` for a token, `op-spec-tokens` for a table, `op-spec-instance` for an instance image, and `op-spec-missing` for what the bundle has nothing for.
