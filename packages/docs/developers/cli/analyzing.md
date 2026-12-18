---
title: Analyzing Designs
description: Audit colors, typography, spacing, and repeated patterns in .fig files.
---

# Analyzing Designs

The `analyze` commands audit a design from the terminal — find inconsistencies, extract the real palette, spot components waiting to be extracted. They run the same analysis tools as MCP and the app's AI, on one page: the page a file opens on, or the app's current page, unless `--page` or `--page-id` names another.

```sh
openpencil analyze colors design.fig --page "Components"
```

## Colors

```sh
openpencil analyze colors design.fig
```

Finds every solid fill, stroke, and shadow color on the page, counts usage, and shows a visual histogram. A color bound to a variable is listed with the variable's name:

```
#1D1B20  ██████████████████████████████ 17155×
#49454F  ██████████████████████████████ 9814×
#FFFFFF  ██████████████████████████████ 8620×
#6750A4  ██████████████████████████████ 3967×
```

## Typography

```sh
openpencil analyze typography design.fig
```

Lists every font family, size, and weight combination with usage counts. Useful for spotting one-off text styles that should be consolidated.

## Spacing

```sh
openpencil analyze spacing design.fig
```

Audits gap, wrap gap, and padding values across auto-layout frames, and marks values off the `--grid` (default 8). Helps identify spacing scale inconsistencies — e.g. a stray `13px` gap among otherwise `8/16/24` values.

## Clusters

```sh
openpencil analyze clusters design.fig
```

Finds repeated node patterns that could be extracted into components. Instances are left out, since they already are components:

```
3771× frame "container" (100% match)
     size: 40×40, structure: Frame > [Frame]
```

## JSON Output

All analyze commands support `--json`, which prints the tool's result as MCP returns it:

```sh
openpencil analyze colors design.fig --json
```

Pipe into `jq`, feed into CI checks, or use in scripts that enforce design token budgets.
