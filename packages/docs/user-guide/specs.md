---
pageClass: guide
title: Specs
description: Write design documentation on the canvas in Markdown, with real component instances in it, and hand it to people and agents as a .md file.
---

# Specs

A spec is a document that sits on the canvas next to the designs it describes. Its text is Markdown, and each block of it is a layer: headings, paragraphs, lists, quotes, code, and instances of your components.

## Add a Spec

Press <Keys mac="D" other="D" />, then click where the spec should start. It opens with a heading ready to type over.

To start from a file, drop a `.md` file on the canvas, or choose **File → Place…**. Opening a `.md` file with **File → Open** makes a new document with the spec in it.

## Write in a Spec

Double-click a block to type in it. The caret lands where you clicked, and clicking another block of the same spec moves into it. Bold, italic, links, and lists work as they do in any text.

Each block you change writes its Markdown back. The blocks you did not touch keep the Markdown exactly as it was written.

## Edit the Markdown

Select the spec and click **Edit Markdown** in the Spec section of the Design panel. Change the text and click **Save**. Blocks that stay the same keep their layers, so comments and selections on them stay put.

## Show a Component

An instance block shows a real instance of a component in the document:

```md
::instance{component="Button" variant="Primary" label="Pay now"}
::
```

`component` names the component or component set. Other attributes pick its variant and set its properties, as design JSX's `<Instance>` does. A block naming a component the document lacks shows its Markdown instead.

The instance is an instance like any other on the canvas: double-click into it to select its layers, change its variant and properties in the Design panel, or edit its text. The block's Markdown follows, with anything the instance overrides written in its props. A change its props cannot describe, such as swapping an instance nested inside it that no instance swap property exposes, or a value bound to a variable, shows on the canvas but leaves the block's Markdown as it was; expose such a layer as a component property to keep it in the Markdown.

## Share a Spec

- **Copy Markdown** copies the spec's Markdown.
- In the **Export** section, add an export and choose **MD** to save it as a `.md` file.

Agents read and edit specs the same way, with the `get_spec` and `edit_spec` tools. See [MCP server](/developers/mcp-server#specs).
