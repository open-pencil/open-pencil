---
title: Convert pen.dev .pen to Figma
description: Convert a pen.dev (formerly Pencil) .pen file to a Figma .fig file, PDF, SVG, PNG, or code with the free, open-source OpenPencil CLI.
---

# Convert pen.dev .pen to Figma

The OpenPencil CLI turns a `.pen` file from pen.dev, formerly called Pencil, into a `.fig` file that Figma and OpenPencil open, or into a PDF, a picture, or code.

## Convert to .fig

```sh
npx @open-pencil/cli convert design.pen
```

This writes `design.fig` beside the file. A `.pen` file stores how its layers are laid out rather than their sizes, so the CLI lays them out again, with text measured in its own fonts, before writing.

## Convert to PDF, SVG, PNG, or code

`export` reads the `.pen` file directly:

```sh
openpencil export design.pen -f pdf
openpencil export design.pen -f svg
openpencil export design.pen -f png -s 2
openpencil export design.pen -f react -o src/components
```

## What carries over

- Frames, shapes, and paths, with their fills, strokes, and effects, mesh gradients included.
- Text, and layout: rows, columns, gaps, and padding.
- Components and their instances, with the changes made to each instance.
- Themes, as collections of variables.
- Icons and images saved next to the file.

Layers from other files the document imports, and script, browser, shader, note, and context layers, are not carried over yet.

## Missing fonts

Install the fonts the design uses for the closest match. When one is missing, the CLI lays the text out in a substitute and names it; pass `--font-policy strict` to stop before writing. See [Missing fonts](./#missing-fonts).

## Questions

**Can I convert back to .pen?** No. OpenPencil reads `.pen` files but does not write them.

**Can I keep editing with my AI agent?** Yes. Open the `.fig` file in OpenPencil, which your agent can drive. See [Coming from pen.dev](/user-guide/coming-from-pen-dev).
