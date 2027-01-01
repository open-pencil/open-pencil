---
pageClass: guide
title: Behaviours
description: Make a component work like a real button, switch, slider, menu, select, or dialog, try it in preview, and export it as Vue or React code.
---

# Behaviours

A behaviour makes a component work like a real control when you preview your design: switches flip, sliders drag, text fields take typing, and selects open their list. It needs no new layers.

It says which of the component's properties hold the control's value, and which of its slots draw its parts. The controls come from [Reka UI](https://reka-ui.com).

<GuidePair>

<GuideImage name="behaviours/closed" alt="A Billing card in preview with a plan select showing Free, above rows for seats, renewal, invoices, and payment" caption="In preview" />
<GuideImage name="behaviours/open" alt="The same card with the select open over the rows, listing Free and Pro under Personal, a dividing line, and Team" caption="Click the select, and its list opens" />

</GuidePair>

## Choose a Control

1. Select a main component or a component set. See [Components](./components) to make one.
2. In the Design panel, click **+** beside **Behaviour**.
3. Pick a control, or type to search for one.

<GuideImage name="behaviours/picker" alt="The Add behaviour list: Button, Text field, Textarea, Number field, Toggle, Switch, Checkbox, and Radio, each with a line on what it does" />

The list holds buttons, text fields, textareas, number fields, toggles, switches, checkboxes, radios, radio groups, toggle groups, sliders, progress bars, tab lists, single tabs, collapsibles, accordions, popovers, tooltips, hover cards, dropdown menus, selects, and dialogs. To remove a behaviour, click **−** beside **Behaviour**.

## Fill In What It Needs

Each control asks for what it works with. A switch needs a property that says whether it is on; a slider needs the slots that draw its track and thumb; a select needs a trigger and the content it opens.

<GuideImage name="behaviours/missing" alt="The Behaviour section for a Switch with the line Still needed: Checked, and a Checked field set to Choose property" />

Until the control works, a line under its name says what's still needed. Click a name in it to go to that row.

In each row, choose the property or slot that does the job. To use a layer you drew as a part, such as a switch's knob, first make it a slot with **Create slot** ([Add Slots](./components#add-slots)). A row can also make what's missing: **Add Off and On variants** adds the variants a value needs, and **Add Thumb slot** adds an empty slot to every variant.

**More options** holds the rows a control can do without, such as a switch's thumb or the property that makes it disabled. Once nothing is missing, the section shows **Ready**. A dialog is ready without a **Title**, but the line recommends one, since the title names the dialog for screen readers.

## Draw Hover, Pressed, and Other States

A control can look different under the pointer, while pressed, when focused with the keyboard, when disabled, and, for fields and other form controls, when invalid. Each of those looks is a variant.

<GuideLegend>

<GuideImage name="behaviours/ready" alt="The Behaviour section for a Switch, marked Ready, with Checked bound to State, Thumb, States bound to Interaction, and a 200 ms Ease out transition" />

- **States** is the variant property that draws them. Under it, choose which of its values is each state; a state set to **None** looks like the default. If the component has no variants yet, **Add state variants** makes one for each state for you to draw.
- **Transition** eases the control from one state to the next. Click **+** to add one, and set its duration and easing. Both can follow [easing and timing variables](./variables#easing-and-timing-variables).

</GuideLegend>

## Make Menus, Selects, and Dialogs

Popovers, tooltips, hover cards, dropdown menus, selects, and dialogs open their content from a trigger. Draw them as a component set with an **Open** property:

1. In the **Open=Off** variant, draw the trigger as it rests.
2. In the **Open=On** variant, draw the content too, where it shows: below or beside the trigger, or over the frame for a dialog. Use absolute position, so the content hangs outside the component instead of making it bigger.
3. Choose the **Open** property, the **Trigger** slot, and the **Content** slot in the Behaviour section.

<GuideImage name="behaviours/open-variant" alt="A Plan select set: the Open=Off variant shows only the trigger, and the Open=On variant shows the trigger with its list below it" />

The closed variant needn't draw the content at all. For a select to show the item you choose, set its **Value**, under **More options**, to the text property its trigger shows.

## Add Headings and Dividers to a List

Every layer in a menu's or a select's list is an item you can choose. To make one a heading or a dividing line, or to group items under a heading:

1. Select the layer inside the main component's list. Select the item itself, not a layer inside it.
2. Under **Behaviour**, set **Role** to **Label**, **Separator**, or **Group**. **Item** makes it an item again.

<GuideImage name="behaviours/role" alt="The Behaviour section for a layer of a Select's list, with Role set to Separator and the hint that only items can be chosen" />

A group's own layers are items, labels, and separators too, and the group is named by its label. Labels and separators are never chosen in preview.

## Try It in Preview

Place an [instance](./components#place-an-instance) of the component in a frame, then press <Keys mac="⌥ ⌘ ↩" other="Ctrl Alt Enter" /> or click ▶ next to **Share**. Preview runs the instances on the page as real controls, in the states you drew; the main components themselves stay still.

- Switches flip, sliders drag, tabs open their panels, and text fields take typing, with the keyboard working as it does in a browser.
- Popovers, menus, selects, and dialogs open from their trigger and close on <Keys mac="Esc" other="Esc" /> or a click outside. A dialog dims the frame it's in.
- **Reset** puts every control back as it was drawn.

To try one frame while you edit the others, click ▶ in [its header](./canvas-navigation#choose-what-frames-show). Several frames can play at once. Click ■ to stop it, or press <Keys mac="Esc" other="Esc" /> while one of its controls has focus.

Prototypes from Figma play here as well. Click a linked layer and the next screen takes the place of the one before; overlays open over it, and frames that scroll in Figma scroll. To play a prototype on its own, click **Preview full screen**: it starts from the selected frame, or where the page's first flow starts.

Preview never changes your file. Frames with [motion](./motion#play-motion-elsewhere) play their timelines too, and controls keep working when you [present slides](./slides). Press <Keys mac="Esc" other="Esc" /> with nothing open to return to editing.

## Take It to Code

Select the component and open the **Code** tab to see it as a Vue component built on Reka UI, or a React component built on Radix. Its states become CSS for hover, pressed, focus, and disabled, and its transition is written as CSS too. [Exported](/developers/cli/exporting) Vue and React components work the same way, and so do Storybook stories for Vue or React; HTML stories show each variant but do not respond to clicks.

Behaviours are saved in `.fig` files with the component, and travel with it when you copy it or publish it in a [library](./component-libraries).

## Ask an Agent

The [AI chat](./ai-chat) and [coding agents](./coding-agents) can add a behaviour for you, such as "make this a switch" or "turn the Plan set into a select", and tell you what a component still needs.
