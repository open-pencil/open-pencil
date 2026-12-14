---
pageClass: guide
title: Exporting
description: Save layers as images, PDF, or slides, or copy them into another app.
---

# Exporting

Save a layer as a file, or copy it straight into another app. To keep working on a design later, [save the document](./files) instead.

## Export a Layer

1. Select one or more layers. With nothing selected, you export the page.
2. In the Design panel, click **+** beside **Export**.
3. Choose a size and a format.
4. Click **Export**.

<GuideLegend>

<GuideImage name="exporting/panel" alt="The Export settings with four numbered controls" />

1. **Scale** sets the image size. Pick one or type your own, such as `2.5`.
2. **Format** sets the file type.
3. **Export** saves every row as a file. Several files arrive in one ZIP.
4. **Preview** shows what you'll get.

</GuideLegend>

To get a layer at several sizes, click **+** again. Each new row doubles the scale of the last.

## Choose a Format

| For | Use |
| --- | --- |
| Screenshots and images with transparency | PNG |
| Photos, where transparency doesn't matter | JPG |
| Smaller images for the web | WEBP |
| Icons and artwork that stay sharp at any size | SVG |
| Printing and sharing pages | PDF |
| Presentations | PPTX |
| Animations for apps and websites | Lottie or dotLottie |
| Diagrams | draw.io |

Scale applies only to PNG, JPG, and WEBP.

Lottie saves one layer, usually a frame, with its timeline as a `.json` file that Lottie players show. dotLottie saves the same animation as a smaller `.lottie` file, with its images as separate files inside it. Text becomes outlines. Each layer keeps its first drop shadow and its layer blur; inner shadows, background blurs, masks, blend modes, and text staggers are left out. A [Lottie animation you brought in](./motion#bring-in-a-lottie-animation) and haven't changed saves as the file it came from.

**File → Export Selection** also saves a `.fig` file with just the selected layers.

## Copy Into Another App

Right-click a layer and choose **Copy/Paste as**.

<GuideLegend>

<GuideImage name="exporting/copy-as" other="exporting/copy-as-other" alt="The Copy/Paste as menu" />

- **Copy as PNG** is for chats and documents. Press <Keys mac="⇧ ⌘ C" other="Ctrl Shift C" />.
- **Copy as SVG** is for code and vector editors.
- **Copy as JSX** is for code.
- **Copy as text** copies the text of a text layer.

</GuideLegend>
