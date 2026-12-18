---
pageClass: guide
title: Slides
description: Make a slide deck in OpenPencil, arrange its slides, add speaker notes and animations, present it, and open or export Figma Slides files.
---

# Slides

A deck is a document of slides, built from the same layers, components, variables, and libraries as your designs. OpenPencil opens and saves Figma Slides files (`.deck`), and exports decks as PDF and PowerPoint.

<GuideImage name="slides/grid" alt="A deck in Grid view: the filmstrip on the left lists five slides in two sections, and the canvas shows them in rows" />

## Make a Deck

On Home, click **Slides**. The new deck starts with one slide.

To work on a Figma Slides deck, open its `.deck` file as you would any other file. Its sections, slide size, speaker notes, skipped slides, transitions, and animations come with it, and saving writes them back.

## Add and Arrange Slides

The filmstrip, where a design shows its pages, lists the slides in order.

- Click **+** at the top of the filmstrip, or press <Keys mac="⇧ S" other="Shift S" />, to add a slide after the selected one. A new slide takes the size of the slide before it.
- Drag a slide in the filmstrip, or on the canvas by its number, to move it. Drop it between two rows of the canvas to start a new section.
- Right-click a slide for more:

<GuideImage name="slides/slide-menu" alt="A slide's menu: New slide, Duplicate, Skip slide, Move to new section, and Delete" />

**Skip slide** keeps the slide in the deck but leaves it out of the presentation and the PDF. Skipped slides lose their number in the filmstrip. **Move to new section** starts a section with the selected slides, and the arrow beside a section's first slide folds it.

Select several slides with <Keys mac="⇧" other="Shift" /> or <Keys mac="⌘" other="Ctrl" /> to duplicate, skip, move, or delete them together.

## Work on One Slide

The button at the top of the filmstrip switches between two views:

- **Grid view** shows the whole deck, a section per row.
- **Slide view** fits one slide on the canvas, the one selected in the filmstrip. Selecting, pasting, and the Layers list stay on that slide. Press <kbd>↑</kbd> and <kbd>↓</kbd> in the filmstrip to go to the slide before or after.

<GuideImage name="slides/slide-view" alt="Slide view: the agenda slide fills the canvas, with its speaker notes below it" />

## Add Speaker Notes

Type in the field under the slide, in Slide view. Drag the line above it to give the notes more room. The notes show in the presenter's window and go into PowerPoint files.

## Change the Slide Size

Click an empty part of the canvas, so that nothing is selected. Under **Slide size** in the Design panel, choose **16:9**, **4:3**, **Square**, or **Portrait**, or type a width and height. Every slide in the deck takes the new size.

With **Scale content** on, what's on each slide is scaled to fit. Turn it off to have the layers follow their constraints instead, as they do when you resize a frame.

## Animate a Slide

Put a slide in Slide view, then open the **Animate** tab, the wand beside **Design** at the top of the right sidebar.

<GuideImage name="slides/animate" alt="The Animate tab: the agenda slide's Push transition, and its steps with the second one's settings open" />

**Slide transition** sets how the presentation moves on to this slide. Click **+** to add one, then choose its style: Dissolve, Smart animate, Push, Slide in, Slide out, Move in, or Move out. Smart animate plays as Dissolve for now, and keeps its setting in Figma Slides files. Set its direction, its duration and easing, and whether it waits for a click or moves on by itself after a delay.

**Animations** brings the slide's layers in, or takes them away, one step at a time:

1. Select layers on the slide.
2. Click **+** beside **Animations**. Each layer becomes a step.
3. Click a step to open its settings: in or out, a fade or a slide and which way, its duration and easing, and whether it starts on a click or after the step before.

Drag steps to change their order, and click **−** to remove one. **Play** shows the slide's steps on the canvas, one after another.

Durations and easings can use [timing and easing variables](./variables), so one change updates every slide that uses them.

## Present a Deck

Click the **Present** button at the top of the right sidebar.

<GuideImage name="slides/present-menu" alt="The Present menu: Present, Present from start, and Present with speaker notes" />

- **Present** starts from the slide you're on, or the selected one.
- **Present from start** starts from the first slide.
- **Present with speaker notes** also opens the presenter's window, to keep on your own screen.

The deck fills the screen, and skipped slides are left out. Buttons, switches, and other controls with [behaviours](./components#make-a-component-work-like-a-control) keep working on the slides.

| To | Press |
| --- | --- |
| Play the next step or slide | <kbd>→</kbd>, <kbd>↓</kbd>, <kbd>Space</kbd>, <kbd>Enter</kbd>, <kbd>Page Down</kbd>, or <kbd>N</kbd>, or click |
| Go back | <kbd>←</kbd>, <kbd>↑</kbd>, <kbd>Backspace</kbd>, <kbd>Page Up</kbd>, or <kbd>P</kbd> |
| Go to the first or the last slide | <kbd>Home</kbd> or <kbd>End</kbd> |
| Stop presenting | <kbd>Esc</kbd> |

### The Presenter's Window

<GuideImage name="slides/presenter" alt="The presenter's window: the agenda slide, the next slide, the agenda's speaker notes, and every slide along the bottom" />

The presenter's window shows the slide on screen, the next one, your notes for this slide, and which step of its animations has played. Along the top are the slide number, a clock, and a timer, which **Restart timer** sets back to zero, and along the bottom every slide, to jump to any of them.

The same keys work in it, and so do the arrows under the slide. Make the notes larger or smaller with the buttons beside them. In the desktop app the presenter's window is a window of its own; in the browser it opens in a new window, which the browser may ask you to allow.

## Export a Deck

Click an empty part of the canvas, so that nothing is selected, then [export the page](./exporting):

- **PDF** makes a page for each slide, in the deck's order, leaving out skipped slides.
- **PPTX** makes a PowerPoint slide for each slide, with its speaker notes. Skipped slides stay in, hidden.

Select slides first to export only those, as images or any other format.

To give a Figma user the deck itself, save it as a `.deck` file.

## Use AI with a Deck

The [AI chat](./ai-chat) and [coding agents](./coding-agents) get tools for decks while one is open. They can read the deck's outline, add and move slides, write speaker notes, skip slides, and set transitions and animations, and they design each slide with the same tools they use on designs.
