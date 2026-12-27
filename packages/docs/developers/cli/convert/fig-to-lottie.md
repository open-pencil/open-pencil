---
title: Convert Figma to Lottie
description: Export a Figma Motion or OpenPencil animation from a .fig file as Lottie JSON or a dotLottie .lottie file, without plugins, using the free, open-source OpenPencil CLI.
---

# Convert Figma to Lottie

The OpenPencil CLI exports an animated frame as a Lottie animation that apps and websites play with any Lottie player. It reads the animations Figma Motion saves in a `.fig` file and those made in OpenPencil's [Motion](/user-guide/motion) panel. No plugin and no Figma account are needed.

Install the CLI first with `npm install -g @open-pencil/cli`, or put `npx @open-pencil/cli` in place of `openpencil` in every command below. See [Install](./#install).

## Find the frame

Lottie holds one animation, so name the frame that plays it. List the layers to find its ID:

```sh
openpencil tree design.fig
```

```text
[0] [page] "Page 1" (1:2)
  [0] [frame] "Spinner" (1:3)
    [0] [rect] "Square" (1:4)
```

## Convert to Lottie JSON

```sh
openpencil export design.fig -f lottie --node 1:3
```

This writes `design.json`, which `lottie-web`, the Lottie apps for iOS and Android, and most players open.

## Convert to dotLottie

```sh
openpencil export design.fig -f dotlottie --node 1:3 -o spinner.lottie
```

A `.lottie` file holds the same animation, compressed, with its images kept as files inside it. It is smaller than the JSON and is what the dotLottie players and LottieFiles expect.

## What carries over

- Moves, turns, scales, opacity, size, corners, fills, and path trims, each with its easing.
- The frame's timeline length. A looping timeline ends where it starts again, so it repeats without a jump; set whether it loops and starts by itself in your Lottie player, as the file does not carry those settings.
- Text, as outlines, so it looks the same without the font.
- Each layer's first drop shadow and its layer blur.

Inner shadows, background blurs, masks, blend modes, and text staggers are left out, and the command names the layers that had them.

## Questions

**Can I export a whole page?** No. Export each animated frame with its own `--node`.

**Can I get CSS or code instead?** Yes. HTML, React, and Vue exports play the timeline as CSS animations. See [Figma to HTML](./fig-to-html).
