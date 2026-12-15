---
title: Inspecting Files
description: Browse node trees, search by name or type, and dig into properties from the terminal.
---

# Inspecting Files

The CLI lets you explore design documents without opening the editor. Every command also works on the live app — just omit the file argument.

::: tip Install

```sh
npm install -g @open-pencil/cli
# or
bun add -g @open-pencil/cli
```

:::

## Document Info

Get a quick overview — page count, total nodes, fonts used, file size:

```sh
openpencil info design.fig
```

## Font Diagnostics

Report requested font faces, available sources, substitutions, and affected layers:

```sh
openpencil fonts design.fig
openpencil fonts design.fig --json
openpencil fonts --document-id tab-123 --page-id 0:1
```

File mode checks all document pages using the CLI host's available fonts without downloading online fonts. Live mode reports the targeted app document/page, whose loaded fonts may differ from the CLI host. Faces are reported as `available`, `substituted`, `saved-glyphs` (missing, but every text using it still draws from the glyphs saved in the file until it is edited), or `unresolved`; JSON output includes `faithful`, `faces`, and `issues`.

Commands that read a document file draw with the fonts installed on the machine, as the desktop app does, before bundled and online fonts: the system and user font folders on macOS, Windows, and Linux (`~/.fonts` and the `fonts` folder of each XDG data directory). Set `OPENPENCIL_FONT_DIRS` to a list of folders, separated as in `PATH`, to read fonts from those instead, or to an empty value to read none, so a CI export does not depend on the machine's fonts. Faces are matched by name, then by the weight and slant the font itself declares.

Use [export font policies](./exporting#font-substitution-policy) to warn about or reject substitutions during file-backed raster and PDF exports.

## Node Tree

Print the node hierarchy of a page:

```sh
openpencil tree design.fig
openpencil tree design.fig --depth 2   # top-level layers and their children
```

```
[0] [page] "Getting started" (0:46566)
  [0] [section] "" (0:46567)
    [0] [frame] "Body" (0:46568)
      [0] [frame] "Introduction" (0:46569)
        [0] [frame] "Introduction Card" (0:46570)
          [0] [frame] "Guidance" (0:46571)
```

## Find Nodes

Search by type:

```sh
openpencil find design.fig --type TEXT
```

Search by name:

```sh
openpencil find design.fig --name "Button"
```

Both flags can be combined to narrow results further.

## Query with XPath

Use XPath selectors to find nodes by type, attributes, and tree structure:

```sh
openpencil query design.fig "//FRAME"
```

### Useful patterns

**By type:**

```sh
openpencil query design.fig "//TEXT"                    # All text nodes
openpencil query design.fig "//COMPONENT"               # All components
openpencil query design.fig "//INSTANCE"                # All instances
```

**By attributes:**

```sh
openpencil query design.fig "//FRAME[@width < 300]"                # Frames under 300px wide
openpencil query design.fig "//*[@cornerRadius > 0]"               # Rounded corners
openpencil query design.fig "//*[@visible = false]"                # Hidden nodes
openpencil query design.fig "//TEXT[@fontSize >= 24]"              # Large text
openpencil query design.fig "//*[@opacity < 1]"                    # Semi-transparent nodes
```

**By name and text content:**

```sh
openpencil query design.fig "//TEXT[contains(@name, 'Button')]"    # Name contains 'Button'
openpencil query design.fig "//TEXT[contains(@text, 'Hello')]"     # Text content contains 'Hello'
```

**By hierarchy:**

```sh
openpencil query design.fig "//SECTION//TEXT"            # Text inside sections
openpencil query design.fig "//FRAME/TEXT"               # Direct text children of frames
openpencil query design.fig "//COMPONENT_SET//INSTANCE"  # Instances inside component sets
```

### Queryable attributes

`name`, `width`, `height`, `x`, `y`, `visible`, `opacity`, `cornerRadius`, `fontSize`, `fontFamily`, `fontWeight`, `layoutMode`, `itemSpacing`, `paddingTop`, `paddingRight`, `paddingBottom`, `paddingLeft`, `strokeWeight`, `rotation`, `locked`, `blendMode`, `text`, `lineHeight`, `letterSpacing`

### Example output

```
  Found 5 nodes

[0] [frame] "Logo  92×32" (0:9)
[1] [frame] "logo-short-6  31×32" (0:10)
[2] [frame] "wrapper  128×73" (0:20)
[3] [frame] "pen-drawing  148×52" (0:21)
[4] [frame] "surprised-emoji  32×32" (0:26)
```

## Node Details

Inspect all properties of a specific node by its ID:

```sh
openpencil node design.fig --id 1:23
```

## Pages

List all pages in the document:

```sh
openpencil pages design.fig
```

Commands that work on one page — `tree`, `find`, `query`, the `analyze` commands, `export`, `eval`, `tool call`, and the `diff` commands that compare layers — take it as `--page` with its name or `--page-id` with its ID from `openpencil pages`, but not both. Without either, they work on the page a file opens on, its first, or the app's current page; `export` takes the first page in both, so the same command exports the same page from a file and from the running app. `tree`, `find`, `query`, `node`, `pages`, and `analyze` run the same tools as MCP, and their `--json` output is the tool's result:

```sh
openpencil tree design.fig --page "Components"
openpencil find design.fig --page-id 0:46566 --type TEXT
```

## Variables

List design variables and their collections:

```sh
openpencil variables design.fig
```

## Live App Mode

When the desktop app is running, omit the file argument — the CLI connects via RPC and operates on the live canvas:

```sh
openpencil documents list    # list open document/page IDs
openpencil tree              # inspect the active live document
openpencil tree --document-id tab-123 --page-id 0:1
openpencil eval --document-id tab-123 --page-id 0:1 -c "..."
```

Use `openpencil documents list --json` in agent workflows, then pass `--document-id` and `--page-id` explicitly instead of relying on the visible active tab/page. To open, save, switch, and close documents, undo, change settings, or call any editor tool, see [Controlling the App](/developers/cli/app-control).

## Lint Designs

Check documents for naming, layout, structure, and accessibility issues:

```sh
openpencil lint design.fig
openpencil lint design.pen --preset strict
openpencil lint design.fig --rule color-contrast
openpencil lint design.fig --list-rules
openpencil lint design.fig --fix -o fixed.fig
```

Use `--json` for machine-readable output; each message carries its `fix` and `suggestions` as data. `--fix` applies the safe fixes — binding colors to the color variable they match and rounding geometry to whole pixels — and writes the result to the `.fig` file given with `-o`.

## JSON Output

All commands support `--json` for machine-readable output — pipe into `jq`, feed to CI scripts, or process with other tools:

```sh
openpencil tree design.fig --json | jq '.children[] | .name'
```
