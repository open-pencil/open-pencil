---
pageClass: guide
title: Opening and Saving
description: Open documents and web pages, place files, and save your work.
---

# Opening and Saving

OpenPencil opens and saves `.fig` files, the same format Figma uses. It opens web pages, pen.dev's `.pen` files, and Sketch files too.

## Open a Document

Press <Keys mac="⌘ O" other="Ctrl O" /> and choose a file, or drag one onto the window. It opens in a new tab.

## Open a Sketch File

Open a `.sketch` file as you would any other. Its pages and layers come across with its symbols and their instances, overrides included, symbols from libraries, shared layer and text styles, and colour variables. Smart Layout and stacks become auto layout wherever auto layout places the layers as Sketch does.

Text uses the fonts the file embeds, or else the installed, local, or bundled font of the same name. A font found in none of them is [missing](./text-editing#when-a-font-is-missing), as in any file. A file in a format too old to open asks to be saved again in a current Sketch first.

In the desktop app on macOS, layers copied in Sketch paste as layers, with the symbols, styles, and colour variables they use.

## Open a Web Page

<GuideLegend>

<GuideImage name="files/open-url" alt="The Open from URL dialog with an address and three window sizes" />

1. Choose **File → Open from URL**.
2. Enter the address.
3. Choose the window size the page is laid out for.
4. Click **Open**.

</GuideLegend>

The page becomes layers you can edit. An address can also lead to an image or a design file.

The page's layers sit in one frame, shown with a globe in the Layers panel, which keeps the address it came from. In the [AI chat](./ai-chat) or a [coding agent](./coding-agents), ask for a page by its address to place it beside your design instead of in a new tab.

The desktop app opens any address and runs the page's scripts first. If that stops at a cookie banner or a sign-in page, turn off **Run the page's scripts**. In the browser, only sites that allow it can be opened, and their scripts don't run.

In the desktop app, text set in the system's own fonts keeps them, as the page showed it: SF Pro, Helvetica, and Times on a Mac, Segoe UI and Arial on Windows, and the fonts your Linux system picks.

To stop, close the tab.

## Add a File to Your Design

Choose **File → Place**, or drag the file onto the canvas. You can place images, SVG files, HTML pages, and [Lottie animations](./motion#bring-in-a-lottie-animation).

## Save

- **Save** with <Keys mac="⌘ S" other="Ctrl S" /> updates the file you opened. Browsers that can't write to your files, such as Firefox and Safari, download it instead.
- **Save as** with <Keys mac="⇧ ⌘ S" other="Ctrl Shift S" /> lets you choose a new name or place.

Files in other formats, such as `.pen` and `.sketch`, are saved as a new `.fig` file, and the original stays as it was. Saved files open in Figma.

## Make a File Smaller

1. Click an empty part of the canvas, so nothing is selected.
2. In the Design panel, look for **Document**.
3. Choose **Smaller** or **Smallest**.

Smaller files take longer to save. **Fast** saves the way Figma does, and Figma opens all three.

## Recover Unsaved Work

OpenPencil keeps a copy of documents you never saved to a file, even after you close their tabs. Home lists them under **Unsaved work**: open one to keep working on it, or choose **Discard** to delete the copy.

The copies stay on this computer, in this browser or app, and don't replace saving. To stop keeping them, turn off **Automatically preserve unsaved work** in **Settings → General → Recovery**.
