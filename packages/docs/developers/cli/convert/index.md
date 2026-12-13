---
title: Convert Design Files
description: Free, open-source file converter for design files. Convert Figma .fig, Sketch, Pencil .pen, draw.io, and Mermaid files to PDF, SVG, PNG, PowerPoint, HTML, or each other from the terminal, with no account.
---

<script setup lang="ts">
import { data as formats } from './formats.data'
</script>

# Convert Design Files

The `openpencil` CLI converts design files on your own computer. It opens Figma `.fig`, Sketch, Pencil `.pen`, draw.io, Mermaid, and HTML files, and writes PDF, SVG, PNG, PowerPoint, HTML, code, or another editable document. You need no account and no design app, and your files never leave your machine.

## Install

```sh
npm install -g @open-pencil/cli
```

Or run it once without installing. The first run downloads the CLI and its rendering engine, which takes a few minutes.

```sh
npx @open-pencil/cli convert design.sketch
```

## Pick a conversion

| From | To | Guide |
| --- | --- | --- |
| Figma `.fig` | PDF, SVG, PNG, PowerPoint, HTML | [Figma to PDF](./fig-to-pdf) |
| Sketch `.sketch` | Figma `.fig` | [Sketch to Figma](./sketch-to-fig) |
| Mermaid `.mmd` | draw.io, SVG, PDF, `.fig` | [Mermaid to draw.io](./mermaid-to-drawio) |

## Convert or export

There are two commands, and the output you want decides which one to use.

- `openpencil convert` writes a whole document that you can keep editing: a `.fig` file or a draw.io diagram.
- `openpencil export` writes a picture, a PDF, a slide deck, or code. Pictures, PDFs, and HTML hold one page, the first unless you pass `--page`; PowerPoint and `.fig` hold the whole document.

```sh
openpencil convert design.sketch                 # design.fig
openpencil convert flow.mmd -f drawio            # flow.drawio
openpencil export design.fig -f pdf              # design.pdf
openpencil export design.fig -f pptx             # design.pptx, every page
```

## Supported formats

<table>
  <thead>
    <tr><th>Format</th><th>Extensions</th><th>Open</th><th>Convert to</th><th>Export to</th></tr>
  </thead>
  <tbody>
    <tr v-for="format in formats" :key="format.label">
      <td>{{ format.label }}</td>
      <td><code v-for="extension in format.extensions" :key="extension">.{{ extension }} </code></td>
      <td>{{ format.reads ? 'Yes' : '' }}</td>
      <td>{{ format.writes ? 'Yes' : '' }}</td>
      <td>{{ format.exports ? 'Yes' : '' }}</td>
    </tr>
  </tbody>
</table>

`openpencil formats` prints the same list for the version you have installed.

## Missing fonts

A file names its fonts but does not always carry them. When a font is not installed, the CLI draws the text in a substitute and tells you which faces it replaced. Pass `--font-policy strict` to stop instead, and run `openpencil fonts design.fig` first to see what a file needs. See [Font Substitution Policy](../exporting#font-substitution-policy).

## More export options

Scale, quality, single layers, Tailwind classes, React and Vue components, and Storybook stories are covered in [Exporting](../exporting).
