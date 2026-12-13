---
title: Convert Figma to HTML, React, or Vue
description: Export a Figma .fig file as HTML and CSS, Tailwind, React components, or Vue components, with design tokens and animations, using the free, open-source OpenPencil CLI.
---

# Convert Figma to HTML, React, or Vue

The OpenPencil CLI writes a `.fig` file's layers as code: an HTML page, a fragment with Tailwind classes, or React and Vue components. Auto layout becomes flexbox and grid, variables become CSS custom properties, and Motion timelines become CSS animations. It runs on your computer without Figma, an account, or a plugin.

Install the CLI first with `npm install -g @open-pencil/cli`, or put `npx @open-pencil/cli` in place of `openpencil` in every command below. See [Install](./#install).

## Convert to an HTML page

```sh
openpencil export design.fig -f html --html standalone
```

This writes `design.html`, a page that opens in any browser. Pick how it is styled with `--css`:

```sh
openpencil export design.fig -f html --html standalone --css inline      # plain CSS rules
openpencil export design.fig -f html --html standalone --css tailwind    # compiled Tailwind classes
```

Add `--assets external` to write the stylesheet and images as files beside the page instead of inside it.

## Convert to an HTML fragment

Without `--html standalone`, the export is the markup alone, ready to paste into a page you already have:

```sh
openpencil export design.fig -f html --css tailwind
```

## Convert to React or Vue components

```sh
openpencil export design.fig -f react -o src/components
openpencil export design.fig -f vue --css tailwind
openpencil export design.fig -f react --node 1:23
```

Each top-level layer of the page becomes a component file, or only the layer `--node` names. A component set becomes one component with its variants as props.

## Pick a page or a layer

An export takes the first page unless you name another:

```sh
openpencil pages design.fig
openpencil export design.fig -f html --page "Marketing"
openpencil tree design.fig                      # layer IDs for --node
```

## What carries over

- Auto layout as flexbox and grid, with gaps, padding, alignment, and how each layer fills or hugs.
- Variables as tokens: a fill bound to `Primary` is `var(--color-primary)`, or `bg-primary` in Tailwind.
- Motion timelines and slide builds as CSS `@keyframes`.
- Text with its fonts, vectors as inline SVG, and images.

The full set of options, including design tokens on their own and Storybook stories, is in [Exporting](../exporting#html-export).

## Questions

**Is the HTML pixel-perfect?** It aims to be close and editable rather than a picture of the design: text reflows and layouts stretch as the page does.

**Can I go the other way?** Yes. See [HTML to Figma](./html-to-fig).
