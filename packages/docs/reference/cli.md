---
title: CLI Reference
description: Complete reference for all openpencil commands, options, and flags.
---

# CLI Reference

Document commands accept a `.fig` file as a positional argument. When omitted, the CLI connects to the running desktop app via RPC. `documents`, `undo`, `redo`, and `settings` always act on the running app.

## info

Show document info — pages, node counts, fonts, file size.

```sh
openpencil info [file] [--json]
```

| Option | Description |
|--------|-------------|
| `--json` | Output as JSON |

## tree

Print the node hierarchy.

```sh
openpencil tree [file] [options]
```

| Option | Description |
|--------|-------------|
| `--page` | Page name (default: first page) |
| `--depth` | Max depth (default: unlimited) |
| `--json` | Output as JSON |

## find

Search nodes by name or type.

```sh
openpencil find [file] [options]
```

| Option | Description |
|--------|-------------|
| `--name` | Node name (partial match, case-insensitive) |
| `--type` | Node type: `FRAME`, `TEXT`, `RECTANGLE`, `INSTANCE`, etc. |
| `--page` | Page name (default: all pages) |
| `--limit` | Max results (default: 100) |
| `--json` | Output as JSON |

## node

Show detailed properties of a node.

```sh
openpencil node [file] --id <id> [--json]
```

| Option | Description |
|--------|-------------|
| `--id` | **Required.** Node ID (e.g. `1:23`) |
| `--json` | Output as JSON |

## pages

List all pages in the document.

```sh
openpencil pages [file] [--json]
```

| Option | Description |
|--------|-------------|
| `--json` | Output as JSON |

## variables

List design variables and collections.

```sh
openpencil variables [file] [options]
```

| Option | Description |
|--------|-------------|
| `--collection` | Filter by collection name |
| `--type` | Filter by type: `COLOR`, `FLOAT`, `STRING`, `BOOLEAN` |
| `--json` | Output as JSON |

## tokens

Print design variables as a stylesheet of CSS custom properties. Default mode values go in `:root`; every other mode overrides them under its condition, `[data-<collection>="<mode>"]` unless the mode names a selector or `@media` query. Aliases stay `var()` references. Tokens or modes that cannot be written are listed on stderr.

```sh
openpencil tokens [file] [options]
```

| Option | Description |
|--------|-------------|
| `--format` | `css` (default), `tailwind` for a Tailwind v4 `@theme` with a `@custom-variant` per mode, `design-md` for a [DESIGN.md](https://github.com/google-labs-code/design.md) of default-mode tokens and text styles, or `dtcg` for W3C design token files |
| `--out`, `-o` | Folder the `dtcg` files are written to; required for that format |
| `--collection` | Filter by collection name; `css` and `tailwind` only |
| `--type` | Filter by type: `COLOR`, `FLOAT`, `STRING`, `BOOLEAN`; `css` and `tailwind` only |
| `--json` | Output as JSON: `{ output, tokenCount, issues }`, the stylesheet or DESIGN.md in `output`, or `{ files, issues }` for `dtcg` |

## export

Export to PNG, JPG, WEBP, SVG, JSX, HTML, `.fig`, or Storybook stories.

```sh
openpencil export [file] [options]
```

| Option | Alias | Description |
|--------|-------|-------------|
| `--format` | `-f` | `png` (default), `jpg`, `webp`, `svg`, `pdf`, `pptx`, `jsx`, `tailwind-jsx`, `html`, `fig`, `storybook` |
| `--output` | `-o` | Output file path (default: `<name>.<format>`); a directory for `storybook` (default: `<name>-stories`) |
| `--scale` | `-s` | Export scale (default: 1) |
| `--quality` | `-q` | Quality 0–100, JPG/WEBP only (default: 90) |
| `--page` | | Page name (default: first page; `fig`, `pptx`, and `storybook` default to every page) |
| `--node` | | Node ID to export (default: all top-level nodes) |
| `--style` | | JSX style: `openpencil` (default), `tailwind` (same as `-f tailwind-jsx`) |
| `--html` | | HTML mode: `fragment` (default), `standalone` |
| `--css` | | HTML CSS output: `inline` (default), `tailwind` |
| `--assets` | | Standalone HTML assets: `inline` (default), `external` |
| `--fonts` | | Standalone HTML font output: `assets`, `none` (default) |
| `--framework` | | Storybook framework: `react` (default), `vue`, `html` |
| `--design-images` | | Storybook: render a PNG per variant for the Design panel (default: on; `--no-design-images` to skip) |
| `--watch` | | Storybook: re-export whenever the document is saved |
| `--beside` | | Storybook: write each document's stories into the document's own folder; the file argument can then be several files or a quoted glob |
| `--thumbnail` | | Export page thumbnail instead of full render |
| `--width` | | Thumbnail width (default: 1920) |
| `--height` | | Thumbnail height (default: 1080) |

## import

Import HTML/CSS/Tailwind, from a file or a web address, into an editable OpenPencil document.

```sh
openpencil import page.html [options]
openpencil import https://example.com [options]
```

A web address is fetched with the stylesheets, fonts, and pictures its page links, and laid out as the HTML engine lays it out; the page's scripts do not run, so a page that builds itself with JavaScript imports as the HTML its server sends. An address that holds something other than a page, such as an image or a PDF, says what it holds and imports nothing.

| Option | Alias | Description |
|--------|-------|-------------|
| `--format` | `-f` | Output format: `fig` (default), `json` |
| `--output` | `-o` | Output file path (default: `<name>.<format>`) |
| `--css` | | CSS file to apply before conversion |
| `--css-text` | | Inline CSS text to apply before conversion |
| `--tailwind` | | Tailwind utility candidates to compile and apply |
| `--tailwind-file` | | File containing Tailwind utility candidates |
| `--page-name` | | Scene graph page name (default: `DOM/CSS`) |
| `--variables` | | Import the page's CSS custom properties as variables and bind the layers that use them |
| `--modes` | | Variable modes as JSON, each a name and the root element's attributes in it; implies `--variables` |
| `--components` | | Make components of the elements the page marks |
| `--json` | | Print a machine-readable summary |
| `--no-icon-names` | | Don't match inline SVG to the Iconify icons it draws |

With `--variables`, each color, length, and number custom property the root element declares becomes a variable: one that is exactly `var(--other)` stays an alias, and `calc()` becomes its result. Paints, shadow colors, radii, spacing, and font sizes bind to the variable their winning declaration names. A color no single property gives gets a variable of its own: named after the property it fades, as `color-mix(in oklab, var(--primary) 80%, transparent)` is `primary 80%`, or after each mode's, as `background | input`, and otherwise numbered, as `Color 1`. `--modes` styles the page in each mode, with the attributes it gives the root element, such as `[{"name":"Light"},{"name":"Dark","rootAttributes":{"class":"dark"}}]`.

With `--components`, `data-op-component="Card"` makes an element a main component, and `data-op-component-set="Button"` around components named by their properties, such as `data-op-component="Size=Small, State=Hover"`, a component set. Inside a component, `data-op-text`, `data-op-visible`, and `data-op-slot` name the text, boolean, or slot property an element sets. `data-op-reka` makes a component behave as a Reka UI control, using the element names Design JSX uses: a component marked `Switch.Root` is a switch, and a box inside it marked `Switch.Thumb` becomes its thumb slot. Beside the root, `data-op-behaviour` binds the control's values to the component's properties by name, in the form the `set_behaviour` tool takes without `kind`, such as `{"values":{"value":"State"}}`. `Tabs.Content` panels side by side under `Tabs.Root` become its panels slot. `data-op-hidden` hides an element's layer once the page is laid out, so it takes no room, as a closed accordion item's content or another tab's panel does until preview shows it.

`data-force-state="hover focus-visible"` shows an element in states a static page cannot be in: `hover`, `active`, `focus`, and `focus-visible`.

Inline SVG marked with `data-icon` becomes that icon, and other inline SVG that draws an Iconify icon from a popular set becomes that icon, as in the app. Matching downloads an icon index from jsDelivr and asks the Iconify API for the candidate icons by name, never sending the SVG; `--no-icon-names` turns matching off, and SVG named by `data-icon` still becomes its icon.

Examples:

```sh
openpencil import card.html --css card.css -o card.fig
openpencil import https://example.com -o example.fig
openpencil import card.html --tailwind "flex flex-col gap-3 w-80 p-6 rounded-xl bg-white" -o card.fig
openpencil import kit.html --css theme.css --modes '[{"name":"Light"},{"name":"Dark","rootAttributes":{"class":"dark"}}]' --components -o kit.fig
```

## eval

Execute JavaScript with the Figma Plugin API.

```sh
openpencil eval [file] [options]
```

| Option | Alias | Description |
|--------|-------|-------------|
| `--code` | `-c` | JavaScript code to execute |
| `--stdin` | | Read code from stdin |
| `--write` | `-w` | Write changes back to the input file |
| `--output` | `-o` | Write to a different file |
| `--json` | | Output as JSON |
| `--quiet` | `-q` | Suppress output |

## analyze colors

Analyze color palette usage across the document.

```sh
openpencil analyze colors [file] [options]
```

| Option | Description |
|--------|-------------|
| `--limit` | Max colors to show (default: 30) |
| `--threshold` | Distance threshold for clustering similar colors, 0–50 (default: 15) |
| `--similar` | Show similar color clusters |
| `--json` | Output as JSON |

## analyze typography

Analyze font family, size, and weight distribution.

```sh
openpencil analyze typography [file] [options]
```

| Option | Description |
|--------|-------------|
| `--group-by` | Group by: `family`, `size`, `weight` (default: show all styles) |
| `--limit` | Max styles to show (default: 30) |
| `--json` | Output as JSON |

## analyze spacing

Analyze gap and padding values across auto-layout frames.

```sh
openpencil analyze spacing [file] [options]
```

| Option | Description |
|--------|-------------|
| `--grid` | Base grid size to check against (default: 8) |
| `--json` | Output as JSON |

## analyze clusters

Find repeated node patterns — potential components.

```sh
openpencil analyze clusters [file] [options]
```

| Option | Description |
|--------|-------------|
| `--limit` | Max clusters to show (default: 20) |
| `--min-size` | Min node size in px (default: 30) |
| `--min-count` | Min instances to form a cluster (default: 2) |
| `--json` | Output as JSON |

## diff create

Patch that turns one node tree into another, as JSX attribute changes plus moved, added, and removed children. Children match by name; see [Comparing designs](/developers/cli/comparing) for the format.

```sh
openpencil diff create [file] --from <id> --to <id> [options]
```

| Option | Description |
|--------|-------------|
| `--from` | Source node ID |
| `--to` | Target node ID |
| `--depth` | Max tree depth (default: 10) |
| `--json` | Output as JSON |

## diff jsx

Structural diff between two nodes as design JSX.

```sh
openpencil diff jsx [file] --from <id> --to <id> [--json]
```

## diff show

Preview the patch that setting JSX attributes on a node would produce, without changing it.

```sh
openpencil diff show <id> [file] --attributes '<jsx attributes>' [--json]
```

`--attributes` takes attributes as the JSX export writes them, such as `'w={200} bg="#FF0000"'`.

## diff apply

Apply a patch from `diff create`, `diff show`, or `diff files`. Every node must still match the patch's old values unless `--force` is set, and nothing changes unless every hunk applies.

```sh
openpencil diff apply <patch> [file] [options]
```

| Option | Alias | Description |
|--------|-------|-------------|
| `--dry-run` | | Validate and list changes without applying |
| `--force` | | Apply even when current values differ from the patch |
| `--write` | `-w` | Write changes back to the input file |
| `--output` | `-o` | Write to a different file |
| `--json` | | Output as JSON |

Pass `-` as the patch path to read it from stdin.

## diff visual

Pixel diff between two rendered nodes, written as a PNG with changed pixels in red.

```sh
openpencil diff visual [file] --from <id> --to <id> --output <png> [options]
```

| Option | Alias | Description |
|--------|-------|-------------|
| `--output` | `-o` | Diff PNG path |
| `--scale` | | Render scale before the max-edge limit (default: 1) |
| `--max-edge` | | Maximum image width or height (default: 1280) |
| `--threshold` | | Color tolerance 0–1; smaller is stricter (default: 0.1) |
| `--json` | | Output as JSON |

## diff files

Structural diff of two documents, page by page. Pages match by name and nodes by name path, so two versions of a file compare even though their node IDs differ. Exits with status 1 when the documents differ and 2 when the options are invalid, such as a `--page` neither document has.

```sh
openpencil diff files <before> <after> [options]
```

| Option | Description |
|--------|-------------|
| `--page` | Compare only the page with this name |
| `--depth` | Max tree depth below each page (default: unlimited) |
| `--json` | Output as JSON |

## documents

Manage documents (tabs) in the running app. See [Controlling the App](/developers/cli/app-control).

```sh
openpencil documents list [--json]
openpencil documents open <file> [--json]
openpencil documents new [--path <file>] [--json]
openpencil documents save [--path <file>] [--document-id <id>] [--json]
openpencil documents close [--save | --discard] [--path <file>] [--document-id <id>] [--json]
openpencil documents activate <document-id> [--page-id <id>] [--json]
```

| Option | Description |
|--------|-------------|
| `--path` | `.fig` path to create or save to; relative to the current directory |
| `--save` | `close`: save unsaved changes first |
| `--discard` | `close`: close without saving; unsaved changes are lost |
| `--document-id` | Target document; defaults to the active tab |
| `--page-id` | Page to switch the activated document to |
| `--json` | Output the result and target document as JSON |

## undo / redo

Undo or redo the newest change made through the CLI or MCP in the running app. Fails when the newest change was made in the editor; see [Controlling the App](/developers/cli/app-control#undo-and-redo).

```sh
openpencil undo [--document-id <id>] [--json]
openpencil redo [--document-id <id>] [--json]
```

## settings

Read and change editor settings in the running app by dotted key. Values parse as JSON, falling back to plain strings.

```sh
openpencil settings get [key] [--json]
openpencil settings set <key> <value> [--json]
```

See [Controlling the App](/developers/cli/app-control#settings) for the available keys.

## tool

List, describe, and call the editor tools that the MCP server exposes.

```sh
openpencil tool list [--json]
openpencil tool describe <name> [--json]
openpencil tool call <name> [file] [options]
```

| Option | Alias | Description |
|--------|-------|-------------|
| `--args` | | Tool arguments as a JSON object |
| `--args-file` | | Read arguments from a JSON file, or `-` for stdin |
| `--write` | `-w` | Headless: write changes back to the input file |
| `--output` | `-o` | Headless: write changes to a different file |
| `--document-id` | | App: target document |
| `--page-id` | | App: target page |
| `--json` | | Output as JSON |
