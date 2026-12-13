---
title: Convert Figma .fig to PDF, SVG, or PNG
description: Open a Figma .fig file without Figma and export it to PDF, SVG, PNG, JPG, editable PowerPoint, or HTML with the free, open-source OpenPencil CLI.
---

# Convert Figma .fig to PDF, SVG, or PNG

A `.fig` file is what Figma saves when you choose **Save local copy**. You can turn one into a PDF, a picture, or a slide deck without Figma, without an account, and without uploading it anywhere.

## Convert to PDF

```sh
npx @open-pencil/cli export design.fig -f pdf
```

This writes `design.pdf` beside the file. Text stays selectable and shapes stay vector.

A PDF holds one page of the design, the first unless you name another. List the pages, then export the one you want:

```sh
openpencil pages design.fig
openpencil export design.fig -f pdf --page "Mobile" -o mobile.pdf
```

## Convert to SVG, PNG, or JPG

```sh
openpencil export design.fig -f svg              # vector, one page
openpencil export design.fig -f png -s 2         # PNG at 2×
openpencil export design.fig -f jpg -q 85        # JPG at quality 85
openpencil export design.fig -f webp
```

An image can hold at most 67 million pixels. For a very tall page, lower the scale or export one frame with `--node`; `openpencil tree design.fig` shows each layer's ID.

## Convert to PowerPoint

```sh
openpencil export design.fig -f pptx
```

Every page becomes slides you can edit in PowerPoint, Keynote, or Google Slides: text stays text and shapes stay shapes.

## Convert to HTML or code

```sh
openpencil export design.fig -f html                      # an HTML page
openpencil export design.fig -f html --css tailwind       # with Tailwind classes
openpencil export design.fig -f react --node 1:23         # one layer as a React component
```

The options are in [Exporting](../exporting#html-export).

## What comes out the same

- Auto layout, components, instances, and variables are resolved as Figma resolves them before anything is drawn.
- Text is set in the file's own fonts when they are installed. When one is missing, the CLI draws a substitute and names it; pass `--font-policy strict` to stop instead. See [Missing fonts](./#missing-fonts).
- FigJam boards (`.jam`) and Figma Slides decks (`.deck`) open the same way.

## Questions

**Do I need Figma or a Figma account?** No. OpenPencil reads the file itself, on your computer.

**Can I export every page into one PDF?** Not yet: export each page with `--page`, or export the whole file to PowerPoint.

**Can I edit the file instead?** Open it in the [OpenPencil editor](/download), which opens and saves `.fig` files.
