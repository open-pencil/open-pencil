---
title: Convert Figma to PowerPoint
description: Convert a Figma .fig file or a Figma Slides deck to an editable PowerPoint .pptx, with text and shapes you can still edit, using the free, open-source OpenPencil CLI.
---

# Convert Figma to PowerPoint

The OpenPencil CLI turns a `.fig` file into a PowerPoint deck whose text and shapes stay editable. It opens in PowerPoint, Keynote, and Google Slides, and needs neither Figma nor an account.

Install the CLI first with `npm install -g @open-pencil/cli`, or put `npx @open-pencil/cli` in place of `openpencil` in every command below. See [Install](./#install).

## Convert to .pptx

```sh
openpencil export design.fig -f pptx
```

This writes `design.pptx`. Every visible top-level layer on every page becomes a slide of its own, in page and layer order: a frame's contents stay editable, and any other layer becomes one picture on its slide.

## Convert one page or one frame

```sh
openpencil export design.fig -f pptx --page "Pitch"
openpencil export design.fig -f pptx --node 1:23
```

`openpencil pages design.fig` lists the pages, and `openpencil tree design.fig` shows each frame's ID.

## Convert Figma Slides

A Figma Slides deck saved as a `.deck` file converts the same way:

```sh
openpencil export pitch.deck -f pptx
```

Each slide becomes a PowerPoint slide with its speaker notes, and skipped slides stay in the deck, hidden.

## What stays editable

- Text, with its font, size, spacing, and line height, as PowerPoint text boxes.
- Rectangles, ellipses, and lines, with their fills and strokes, as PowerPoint shapes.
- A frame's plain fill, as the slide's background.

Vectors, gradients, and layers with blend modes become pictures in the slide, so they look as designed but are not editable as shapes. A frame with a mask among its layers, or with content its clipping cuts off, becomes one picture as a whole, its text included.

The first slide sets the deck's size: 13.33 inches wide when it is landscape, 7.5 inches wide when it is portrait, at its own proportions. Every other frame is scaled to fit that slide.

## Questions

**Do I need the fonts installed?** PowerPoint draws the text in the fonts the design names, so install them on the computer that shows the deck. When the CLI cannot find a font while drawing a picture, it substitutes one and says which.

**Why does a large file fail?** A layer that becomes a picture can hold at most 67 million pixels, so a very large frame with a vector or gradient cannot be drawn. Export the pages you need with `--page`, or single frames with `--node`.

**Can I get a PDF instead?** Yes. See [Figma to PDF](./fig-to-pdf), which exports one page at a time.
