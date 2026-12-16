---
title: Convert draw.io to Figma, PDF, or SVG
description: Convert a draw.io or diagrams.net diagram, including .drawio.png and .drawio.svg files, to a Figma .fig file, PDF, SVG, or PNG with the free, open-source OpenPencil CLI.
---

# Convert draw.io to Figma, PDF, or SVG

The OpenPencil CLI reads draw.io diagrams, also known as diagrams.net, and writes them as a `.fig` file of editable shapes and connectors, or as a PDF or a picture. It reads the `.drawio.png` and `.drawio.svg` pictures that carry their diagram inside, too.

Install the CLI first with `npm install -g @open-pencil/cli`, or put `npx @open-pencil/cli` in place of `openpencil` in every command below. See [Install](./#install).

## Convert to .fig

```sh
openpencil convert diagram.drawio
```

This writes `diagram.fig`, a board whose shapes, labels, and connectors are each their own layer. Open it in the [OpenPencil editor](/download).

## Convert to PDF, SVG, or PNG

```sh
openpencil export diagram.drawio -f pdf
openpencil export diagram.drawio -f svg
openpencil export diagram.drawio.png -f png -s 2
```

A diagram with several pages exports its first page unless you name another with `--page`; `openpencil pages diagram.drawio` lists them.

## Convert back to draw.io

draw.io is written as well as read, so a board made in OpenPencil, or a Mermaid flowchart, converts to it:

```sh
openpencil convert board.fig -f drawio
openpencil convert flow.mmd -f drawio
```

See [Mermaid to draw.io](./mermaid-to-drawio).

## Questions

**Do I need draw.io installed?** No. OpenPencil reads and lays out the diagram itself.

**Which extensions are read?** `.drawio`, `.dio`, `.drawio.png`, and `.drawio.svg`.
