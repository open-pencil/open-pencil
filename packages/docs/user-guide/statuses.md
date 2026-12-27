---
pageClass: guide
title: Statuses
description: Mark where each screen or component stands, such as Draft, In review, or Ready for dev, and choose the statuses your team uses.
---

# Statuses

A status tells everyone where a part of the design stands: still a draft, waiting for review, or ready to build. Sections, frames, components, and instances can show one beside their name on the canvas.

<GuideImage name="statuses/canvas" alt="A Cart section with an In review label beside its title, a Payment frame with a green dot after its name, and the Status section of the Design panel showing In review" />

## Give a Layer a Status

1. Select a section, frame, component, or instance that sits directly on the page or in a section.
2. In the Design panel, click **+** beside **Status** and choose a status.

A section shows its status as a label beside its title; a frame or component shows a colored dot after its name.

With several layers selected, the status applies to all of them. If only some can take one, the panel says how many it was set for.

## Change or Remove a Status

Choose another status from the menu in the **Status** section, or click **−** to remove it. On the canvas, click a section's label or a frame's dot for the same choices.

A frame inside another frame, or inside a section that shows its own status, doesn't show one. If it already had a status, the panel names the layer that hides it, and the status shows again once the layer moves out.

## Choose Your Statuses

Every file keeps its own list of statuses. A new file starts with Figma's **Ready for dev** and **Completed**.

1. With nothing selected, click the button beside **Statuses** in the Design panel. **Edit statuses…** in a layer's Status section or its canvas menu opens the same dialog.
2. To start from a ready-made list instead, pick a **Preset**; it replaces the whole list: **Figma handoff**, **Simple** (Draft, In progress, Done), or **Design review** (Draft, In review, Changes requested, Approved, Ready for dev, Shipped).
3. Rename a status, click its dot to change its color, drag it to reorder, or type a name under the list and press Enter to add one.
4. Click **Apply**, then close the dialog.

Before you apply, the dialog shows how many layers would move from one status to another. When you delete a status that layers use, choose where they go: another status or none. Applying is one undo step.

## Work With Figma Files

**Ready for dev** and **Completed** open and save as Figma's own statuses, so they show in Figma and in Dev Mode. They stay Figma's after a rename, so the presets' **Done** and **Shipped** save as Completed; the dialog marks these statuses. Other statuses stay in the file for OpenPencil, and a status changed in Figma wins when the file opens again.

## Let Agents Read and Set Statuses

AI chat and coding agents can list the layers with each status and set them, for example to find everything still in review. Scripts use `openpencil.statuses` and `openpencil.setStatus`; see [Scripting](/developers/cli/scripting) and the [MCP server's tools](/developers/mcp-server#statuses).
