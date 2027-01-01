---
pageClass: guide
title: Motion
description: Animate the layers of a frame over a timeline in OpenPencil, retime keyframes and presets, and take the motion to Figma and into exported code.
---

# Motion

Motion animates the layers of a frame over a timeline, as Figma's Motion does. A layer moves, turns, scales, fades, and changes size and corners as its keyframes say, and Figma's motion presets bring layers in or take them away. Figma files keep their motion when you open, save, or copy them.

<GuideImage name="motion/timeline" alt="The Motion tab beside the canvas, and the timeline under it: the Card's opacity and position keyframes, and the Scale and Opacity presets of the Badge and the Button" />

## Open the Timeline

Select a frame, or any layer in it, and open the **Motion** tab, the diamond beside **Design** at the top of the right sidebar. The frame's timeline opens under the canvas. Drag the line above it to give it more room.

The timeline lists the layers that move. Under each layer are the fields it animates, each with its keyframes, and the presets it plays as bars. The arrow beside a layer folds it, and the last button of the timeline's toolbar folds or unfolds them all. Click a row to select its layer.

While the Motion tab is open, the canvas shows the frame at the playhead. Leave the tab, and the layers show and edit as they rest.

## Play and Scrub

Click **Play** to play the timeline from the playhead, and again to pause it. Drag the playhead along the ruler to see any moment, and read the time beside **Play**.

With the playhead focused, <kbd>←</kbd> and <kbd>→</kbd> step one frame, and <kbd>Home</kbd> goes to the start. The buttons at the end of the ruler zoom the timeline in and out; you can also pinch on a trackpad, and swipe sideways to move through time. On each field's row, the arrows go to the previous or next keyframe.

The settings button beside the time sets the timeline's **Duration** and its **Playback**: once, or in a loop.

<GuideImage name="motion/settings" alt="Timeline settings: a duration of 1600 ms, and Playback set to once or loop" />

## Animate a Layer

Put the playhead where a change should land, then change the layer:

- In the Motion tab, change its **Position**, **Scale**, **Rotation**, **Size**, **Opacity**, or **Corner radius**.
- On the canvas, move it, or resize or turn a layer that has no children.

A layer with a [3D transform](./drawing-shapes#tilt-a-layer-in-3d), or a frame with **Perspective**, has those settings in the Motion tab too. Add them first from **Effects** in the Design tab; **X rotation** from 0 to 360 then turns a card over.

Each change adds a keyframe at the playhead. The first time a field changes after the start, it also keeps its old value in a keyframe at the layer's keyframe before, or at the start, so the field animates from where it was. Changed at the start itself, the field takes the new value from there on.

The diamond beside a row of the Motion tab keys every field of that row where they stand, such as both X and Y of **Position**. It is filled when the playhead is on a keyframe of the row; click it then to remove that keyframe.

## Retime and Ease

- Drag a keyframe along its row to change when it plays. It stops at the keyframes on either side, and <kbd>Esc</kbd> puts it back while you drag.
- Click the stretch between two keyframes to set how it eases into the second one, in the Motion tab. An easing can be one of your [easing variables](./variables), so one change updates every stretch that uses it.

<GuideImage name="motion/easing" alt="The Motion tab's Position Y easing for the stretch the timeline picked: Gentle" />

## Presets

Presets are Figma's ready-made animations: **Position**, **Scale**, **Rotation**, **Size**, **Opacity**, **Path**, which draws, erases, or runs along a layer's stroke, and **Text**, which moves, fades, or blurs text in by letter, word, line, or paragraph. Layers keep the presets they come with from Figma files, and an [AI agent](#use-ai-with-motion) can add them.

- Drag a preset's bar to move it, or drag either end of the bar to make it shorter or longer.
- Click the bar to select its layer and open the preset in the Motion tab: its **Delay**, **Duration**, and easing.

<GuideImage name="motion/preset" alt="The Badge's Scale preset in the Motion tab: a delay of 500 ms, a duration of 500 ms, and Ease out" />

The **Animations** section of the Motion tab lists the presets of the selected layer. Click one to open it, and click **−** to remove it.

## Bring In a Lottie Animation

1. Choose **File → Place**, or drag a Lottie `.json` or `.lottie` file onto the canvas.
2. The animation becomes a frame of its size with a timeline that loops. Each of its layers becomes a layer you can select, and its keyframes become tracks you can retime and ease.

Paths that change shape get a **Shape** lane in the timeline, with a keyframe for each shape. The layers panel marks the frame with a film strip. Select it to see the **Lottie** section: how long the animation runs, and what the file has that OpenPencil leaves out, such as masks, text layers, and paths that gain or lose points or open or close, whose layer keeps its first shape.

- Until you change it, the canvas, the timeline, and preview draw the animation as its file plays in a Lottie player, what OpenPencil leaves out included, and its layers stay there to select and inspect.
- Once you change a layer or a keyframe, the section says **Modified**, and the canvas draws the layers instead. Click ↺ to put the animation back as the file has it.
- Click the unlink button to make the frame ordinary layers.
- Exporting a frame you haven't changed as Lottie or dotLottie saves the file it came from, with everything OpenPencil left out still in it.
- HTML, Vue, and React export play the animation with the dotLottie player on a canvas in place of its layers: the file it came from, or a file made from your edits once you change it.

## Play Motion Elsewhere

- **Preview.** Press <Keys mac="⌥ ⌘ ↩" other="Ctrl Alt Enter" /> or click ▶ next to **Share**, and every frame on the page plays its timeline as it would on a page, looping where it loops. The pause button beside **Previewing** holds them all where they are and plays them on; **Reset** plays them from the start, and also starts the timelines set not to play by themselves.
- **One frame.** Click ▶ in a frame's [header](./canvas-navigation#choose-what-frames-show) to play its timeline in place while you edit around it. Its header then has buttons to pause it, restart it, and stop it.
- **Figma.** Saving or copying keeps the keyframes, the presets, and how each timeline plays. Presets you add or change in OpenPencil play in Figma, with their settings in its Motion panel. Figma has no keyframes for a path's shape: the file keeps them for OpenPencil, and Figma shows the first shape.
- **Slide decks.** Presenting a slide plays its timeline. To animate a deck's slides step by step, use the [Animate tab](./slides#animate-a-slide).
- **Code.** In the **Code** tab, HTML and Tailwind play the timeline as CSS animations, and React and Vue components play it with the Motion library: `motion/react` in React and `motion-v` in Vue. Vector layers' fill and stroke animations, path trims, and the Text and Path presets export too; changes to a path's shape are not exported yet. See [Motion in exported code](/developers/cli/exporting#motion-in-exported-code).

## Use AI with Motion

The [AI chat](./ai-chat) and [coding agents](./coding-agents) write motion in design JSX: keyframes on any layer, presets, and a frame's timeline. Ask them to animate a frame, and change what they made on the timeline.
