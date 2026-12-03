---
title: Spec bundles
description: Render an OpenPencil spec on your own site, with its token values and component images, through Comark.
---

<script setup lang="ts">
import CheckoutSpec from './CheckoutSpec.vue'
</script>

# Spec bundles

A [spec](../../user-guide/specs) is Markdown, so it renders anywhere Markdown does, except for the parts only its document knows: the values its `:token`s show, its `::tokens` tables, and the components its `::instance` blocks draw. A **spec bundle** is a `.spec.json` file holding the Markdown together with those parts, and [`@open-pencil/comark`](https://github.com/open-pencil/open-pencil/tree/master/packages/comark) renders it on [Comark](https://comark.dev)'s Vue renderer, in VitePress or any Vue app.

This page renders one. Its Markdown names two tokens, a variable collection and two variants of a Button component, all from the document it was exported from:

<CheckoutSpec />

A bundle is a snapshot: it shows the values and the components as they were when it was exported. Export it again when the design changes.

## Export a bundle

In the editor, select the spec, add an export in the **Export** section of the Design panel, choose **Spec bundle**, and click **Export**.

From the command line, export the spec by its ID, which `openpencil tree` lists:

```sh
openpencil tree design.fig
openpencil export design.fig --format spec --node 12:3 -o checkout.spec.json
```

A script or CI job can export bundles this way whenever the document changes.

## What a bundle holds

```json
{
  "format": "openpencil.spec/1",
  "markdown": "# Checkout button\n\nIts fill is :token{name=\"color/primary\"} …",
  "tokens": { "color/primary": { "text": "#3366FF", "color": "#3366FF" } },
  "tables": {
    "Brand": { "name": "Brand", "modes": ["Mode 1"], "rows": [{ "name": "color/primary", "values": [{ "text": "#3366FF", "color": "#3366FF" }] }] }
  },
  "instances": { "[[\"Variant\",\"Primary\"],[\"component\",\"Button\"]]": "data:image/png;base64,…" }
}
```

- `tokens` are keyed by the name a `:token` gives, each the text it shows and, for a colour, the colour of its swatch, in the mode the spec shows.
- `tables` are keyed by the collection a `::tokens` names, with a column per mode.
- `instances` are keyed by the props an `::instance` is written with, each a PNG drawn at twice its size.

`readSpecBundle` checks a bundle's shape and format before you render it, and returns an error for a file it cannot read.

## Render it with Vue

Install the package and Vue:

```sh
npm install @open-pencil/comark vue
```

Read the bundle and define a component for it. In VitePress, put this in a component and use it on a page, as this page does:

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

`defineSpecComponent` is Comark's `defineMarkdownComponent` with the parser plugins a spec is written with, so the rest of the Markdown renders as Comark renders it. Pass `components` to render headings, tables or code with your own elements, or use `specElements(bundle)` in a Comark component of your own.

## Style it

The rendered parts carry classes for your styles:

| Class | On |
| --- | --- |
| `op-spec-token` | a token's value |
| `op-spec-swatch` | a colour token's swatch |
| `op-spec-tokens` | a `::tokens` table |
| `op-spec-instance` | an instance's image |
| `op-spec-missing` | a token, table or instance the bundle has nothing for, shown as the name the Markdown gives |

Instance images show at the size the component has on the canvas and stay sharp on dense screens.
