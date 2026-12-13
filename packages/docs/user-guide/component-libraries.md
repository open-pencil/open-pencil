---
pageClass: guide
title: Component Libraries
description: Publish components, styles, and variables from one file, use them in others, and take their updates.
---

# Component Libraries

A library shares a file's components, styles, and variables with your other files. Each time you publish, it saves a new version. Files that use the library choose when to take it.

## Publish a Library

1. Open the file with the components you want to share.
2. Open **Assets**, then click **Manage libraries** beside the search field.
3. Click **Publish library**.
4. The first time, give the library an ID and a name. The ID can't change later.
5. Tick the changes to publish, and add a description if you like.
6. Click **Publish library**.

<GuideImage name="component-libraries/publish" alt="Publish library with the ID acme-ui, the name Acme UI, and the Button component ticked" />

A library always carries every style and variable collection in the file. Changes you leave unticked wait for the next time.

## Use a Library

1. Open **Assets → Manage libraries** in the file that needs it.
2. Turn the library on in **Browse libraries**.
3. Place its components from **Assets** as you place your own.

A library's styles and variables can also be used on their own. The style pickers for fills, strokes, effects, text, and layout grids list them under the library's name, after the file's own, and the variable pickers list its variables under the library and collection. Choosing one brings it into the file.

A component brings the styles and variables it uses. A library's styles and variables can't be edited in a file that uses them: change them in the library's file and publish again. Instances stay editable like any other.

## Try Components Before Placing Them

**View → Components…** opens the component browser on this file's components; the libraries the file uses are listed under it. It also opens from the **Components** section of the page's properties when nothing is selected, from **Assets** (the browse button, a click on a component, or **View details**), from **Browse library** in **Manage libraries**, and from **Explore component** on a selected instance, which starts with that instance's property values. Its slots come along with the instances in them; other layers in a slot stay behind.

Pick a component to see it in the **Playground**, with its description, documentation links, and property controls, slots included. Changing a property changes only the preview, never the file. A component set also has a **Variants** view that lays every variant out by its properties; click one to try it in the playground. **Insert instance** places the component as you set it up in the middle of the view, and **Go to main component** shows this file's own component on its page.

## Update to a New Version

When you open a file whose libraries published something newer, a notice says so; **Review** opens **Manage libraries → Updates** to see what changed. Nothing changes in your file until you choose.

1. Compare an instance before and after the update.
2. Update the selected instance, every instance of that component, the instances on this page, or all of them.

A library whose new version changes none of your instances, such as one changing only styles or variables you use, gets a row of its own; **Update** brings its styles and variables up to date.

Instances keep the changes you made to them, also on layers the library renamed. They lose only changes on layers the library removed. When an instance's variant is gone from the new version, the review says which variant it falls back to. **Undo** takes an update back.

## Where Libraries Live

**Local** libraries are the ones published in this browser or app, and stay there. **Storage** libraries live in the [S3-compatible bucket](./cloud-storage) you set up, so other people can use them. **Workspace** libraries live in the OpenPencil Cloud workspace of the file you have open. Switch between them at the top of **Browse libraries**.

### Workspace Libraries

On Cloud, a library is a file of the workspace. Publishing it saves the file, adds a named version to its history, and publishes that version, so the library's versions are the file's.

- Anyone in the workspace can use its libraries. Only people who can edit a library's file can publish it.
- Each library ID belongs to one file of the workspace, the first published under it, and stays its own while the file is in Trash. A copy of a library's file publishes as a library of its own: **Publish library** asks it for a new ID.
- Moving the file to Trash takes the library out of the workspace's list. Files that use it keep the versions they have.
- Versions a library was published at stay in the file's history, also on plans that keep 30 days of it, since files that use the library may still need them.

### Community Libraries

Libraries published by the OpenPencil Cloud gallery, such as **shadcn/ui**, show under **Community** in **Browse libraries**, whichever source you choose and without signing in. Any file can turn them on, place their components, and take their updates as the gallery publishes new versions. They can't be published from your files. Each library shows its license beside its asset count, and its gallery page credits the projects it is made from; shadcn/ui comes under the MIT License, and its file's cover credits shadcn/ui, Radix Primitives, Lucide, and Geist.

Versions you've used are kept on your computer, so their components still show and can be placed while you're offline. A file keeps the library versions it uses when you save it, and opens the same way even when the library can't be reached.
