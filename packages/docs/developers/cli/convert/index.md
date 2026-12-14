---
title: Convert Design Files
description: Free, open-source file converter for design files. Convert Figma .fig, Sketch, pen.dev .pen, draw.io, Mermaid, and HTML files to PDF, SVG, PNG, PowerPoint, Lottie, HTML, React, or each other from the terminal, with no account.
---

<script setup lang="ts">
import { data as formats } from './formats.data'
</script>

# Convert Design Files

The `openpencil` CLI converts design files on your own computer. It opens Figma `.fig`, Sketch, pen.dev `.pen`, draw.io, Mermaid, and HTML files, and web pages, and writes PDF, SVG, PNG, PowerPoint, Lottie, HTML, React and Vue code, or another editable document. You need no account and no design app, and your files are never uploaded.

## Install

```sh
npm install -g @open-pencil/cli
```

Or run it once without installing. The first run downloads the CLI and its rendering engine, which takes a few minutes.

```sh
npx @open-pencil/cli convert design.sketch
```

The guides write every command as `openpencil`; without the global install, put `npx @open-pencil/cli` in its place.

## Pick a conversion

| From | To | Guide |
| --- | --- | --- |
| Figma `.fig` | PDF, SVG, PNG, JPG, WEBP | [Figma to PDF](./fig-to-pdf) |
| Figma `.fig`, Figma Slides `.deck` | PowerPoint `.pptx` | [Figma to PowerPoint](./fig-to-pptx) |
| Figma `.fig` | HTML, Tailwind, React, Vue | [Figma to HTML](./fig-to-html) |
| Figma `.fig` | Lottie, dotLottie | [Figma to Lottie](./fig-to-lottie) |
| HTML, a web page | Figma `.fig` | [HTML to Figma](./html-to-fig) |
| Sketch `.sketch` | Figma `.fig` | [Sketch to Figma](./sketch-to-fig) |
| pen.dev `.pen` | Figma `.fig` | [pen.dev to Figma](./pen-to-fig) |
| draw.io `.drawio` | Figma `.fig`, PDF, SVG | [draw.io to Figma](./drawio-to-fig) |
| Mermaid `.mmd` | draw.io, SVG, PDF | [Mermaid to draw.io](./mermaid-to-drawio) |

## Convert or export

Three commands cover every conversion, and what you start from and want decides which one to use.

- `openpencil convert` writes a whole document that you can keep editing: a `.fig` file or a draw.io diagram.
- `openpencil export` writes a picture, a PDF, a slide deck, an animation, or code. Pictures, PDFs, and HTML hold one page, the first unless you pass `--page`; PowerPoint and `.fig` hold the whole document, and Lottie the one layer `--node` names.
- `openpencil import` turns HTML, from a file or a web address, into a `.fig` file, with options for CSS, Tailwind, variables, and components.

```sh
openpencil convert design.sketch                 # design.fig
openpencil convert flow.mmd -f drawio            # flow.drawio
openpencil export design.fig -f pdf              # design.pdf
openpencil export design.fig -f pptx             # design.pptx, every page
openpencil import https://example.com            # example.com.fig
```

## Experimental FIG ↔ PIX

```sh
openpencil convert design.pix -f fig -o design.fig
openpencil convert design.fig -f pix -o design.pix --pix-schema schema.bin
```

For FIG to PIX, supply the normalized Kiwi v10.04 schema separately. These routes stop on known fidelity gaps unless you pass `--allow-partial`. That flag reports known limitations but still refuses invalid or ambiguous data. Complex instances may remain expanded, and native editing and rendering parity are not guaranteed. The experiment is available only through `convert`, not the editor or the regular format registry.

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

A file names its fonts but does not always carry them. When a font is not installed, the CLI can download it from Google Fonts or Fontsource, asking for it by name. Your file is never sent, but when Google's language files do not cover some characters the text uses, such as rare symbols, the request names those characters so Google can send a font cut to them. When no provider has the font, the CLI draws the text in a substitute and tells you which faces it replaced. For PNG, JPG, WEBP, PDF, and Lottie exports and for `convert`, pass `--font-policy strict` to stop instead, and run `openpencil fonts design.fig` first to see what a file needs. See [Font Substitution Policy](../exporting#font-substitution-policy).

## More export options

Scale, quality, single layers, Tailwind classes, React and Vue components, and Storybook stories are covered in [Exporting](../exporting).
