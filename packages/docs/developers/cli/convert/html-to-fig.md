---
title: Convert HTML to Figma
description: Turn a web page, an HTML file, or Tailwind markup into editable Figma .fig layers with auto layout, variables, and components, using the free, open-source OpenPencil CLI.
---

# Convert HTML to Figma

The OpenPencil CLI lays out HTML and CSS the way a browser does and writes the result as a `.fig` file of editable layers. Boxes become frames with auto layout, text stays text, and inline SVG stays vector. Open the file in Figma or in the [OpenPencil editor](/download).

Install the CLI first with `npm install -g @open-pencil/cli`, or put `npx @open-pencil/cli` in place of `openpencil` in every command below. See [Install](./#install).

## Convert a web page

```sh
openpencil import https://example.com
```

This writes `example.com.fig`, named after the site. The page is laid out in a frame the size of a desktop browser window, 1440 by 900, with its background, stylesheets, web fonts, and images loaded as a browser would load them.

## Convert an HTML file

```sh
openpencil import page.html
openpencil import page.html -o design.fig
```

A file imports as loose layers, as a snippet pasted into the editor would, so a fragment such as one card or one section stays its own size. Stylesheets, images, and fonts it links to are read from beside the file.

## Add CSS or Tailwind

Apply styles the HTML does not carry itself, such as a stylesheet a build step would add, or Tailwind classes:

```sh
openpencil import card.html --css styles.css
openpencil import card.html --tailwind "flex gap-4 p-6 rounded-xl bg-white"
openpencil import card.html --tailwindFile classes.txt
```

`--tailwind` and `--tailwindFile` name the utility classes to compile, the ones the markup uses.

## Keep variables and themes

```sh
openpencil import page.html --variables
openpencil import page.html --modes '[{"name":"Light"},{"name":"Dark","rootAttributes":{"class":"dark"}}]'
```

`--variables` turns the page's CSS custom properties, such as `--color-primary`, into variables, and binds the layers whose styles use them. `--modes` imports the page once per theme, by the attributes its root element has in that theme, and gives each variable a value per mode. A property stays bound only when every theme sets it with the same variable; one that a theme sets to a plain value instead keeps that value, unbound.

## Make components

Mark elements in the HTML, and `--components` makes components of them:

```html
<button data-op-component="Button">Save</button>
```

```sh
openpencil import page.html --components
```

Component sets, text and boolean properties, slots, and interactive controls have attributes of their own, listed in the [command reference](/reference/cli).

## Convert HTML to PNG, PDF, or SVG

`export` reads an HTML file directly:

```sh
openpencil export page.html -f png -s 2
openpencil export page.html -f pdf
```

## Questions

**Is the page rendered in a browser?** No. OpenPencil lays it out with its own engine, built on Servo's style system, so it needs no browser and runs anywhere the CLI does.

**Are icons named?** Inline SVG icons are matched against the popular Iconify sets and named after the icon they draw. This downloads an icon index, about 2 MB; pass `--no-icon-names` to skip it.

**Does JavaScript run?** No. The page is imported as its HTML and CSS stand, so a page that builds itself with JavaScript imports as its starting markup.
