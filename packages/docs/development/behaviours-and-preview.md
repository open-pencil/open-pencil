---
title: Behaviours and Preview
description: How components become working controls, how agents and scripts author them, and how preview runs them as live Reka UI islands.
---

# Behaviours and Preview

A behaviour makes a main component or component set work as a real control: a Switch, Slider, Tabs, Text field, and so on, after [Reka UI](https://reka-ui.com)'s primitives. It adds no node types. It describes which of the component's existing properties hold the control's values, which of its slots draw the control's parts, and which variants draw its interaction states. Preview then runs the control as the real Reka UI component, and code export can generate the same.

## The model

The model lives in `@open-pencil/scene-graph` (`packages/scene-graph/src/behaviours/`).

- **Kinds and contracts** (`kinds.ts`). `BEHAVIOUR_CONTRACTS` gives each kind its values and parts, keyed by kind, so a kind without a contract does not type-check. Contracts follow Reka UI's anatomy: every Reka subcomponent is a slot of the component, the component itself is the root, and a slot that holds repeated parts names the Reka part of its children, such as the tab list's triggers or a group's items. `missingBindings` lists the required values and parts still unbound, which keep a behaviour from being ready, and `recommendedBindings` the optional parts a contract marks `recommended`, such as a dialog's title, which names it to assistive technology but never blocks it.
- **Listing parts** (`listing.ts`). A menu's content and a select's viewport list their children as items, except a child marked as a group, label, or separator (`LISTING_PARTS`), after Reka's and Radix's `Group`, `Label`, and `Separator`; a group's children are items, labels, and separators again. A listing can hold any number of each, so the mark is the layer's own `listingPart` plugin data rather than a slot binding: it is content, so it travels with the layer into instances, copies, libraries, and `.fig` files, instance sync keeps a copy's mark the component's, as it keeps the slot a layer serves, and a layer an instance puts in the slot carries its own. `listingFrame` finds the slot a component lists, `listingEntries` walks a listing in order, and `listingPlace` finds the listing a layer of a main component is an entry of, which the panel's **Role** field and `openpencil.setListingRole` check; `openpencil.getBehaviour(...).listing` and `get_behaviour` report the entries with their roles, a group's inside it.
- **Content marks in instances** (`packages/scene-graph/src/instances/content-marks.ts`). Every `content` plugin-data field a component's layer carries reaches its copies when instances sync, as the behaviour, a listing mark, an icon, or a spec block do. A mark that belongs to paints follows as those paints do, so a copy that overrides them keeps its own: an OkHCL color and an icon path's tint per fill or stroke list, and a shader or mesh entry per image its fills, strokes, or Shader effect show. A swapped nested instance shows another component, so it keeps every mark but its place in a listing, and a layer an instance puts in its own slot is never synced. A new `content` field follows unless it is added to `PROPERTY_MARKS` with the property that keeps it.
- **Storage** (`schema.ts`, `model.ts`). A behaviour is stored as the `behaviour` field of OpenPencil's plugin data on the component or set, with properties and slots bound by id. Its role is `content`, so it travels with library assets and counts towards their update hash. `.fig` export renames the bound ids to the GUIDs it gives the properties.
- **Values**: a boolean is a variant property (with the values that mean on and off) or a boolean property; text is a text property; a number is the behaviour's own range, since Figma has no number property; a choice is which child of a slot is active.
- **States**: a variant property whose values draw rest, hover, pressed, focus, disabled, and, for a form control (`hasInvalidState`), invalid. `interactionStatesOf` lists the states a kind shows. Invalid is also a boolean value of form controls, for sets that draw it on a property of its own.
- **Transition** (`transition.ts`). An optional duration in seconds and an easing, each with the id of a TIMING or EASING variable it follows; the values stay beside the ids, as Figma keeps a prototype action's duration and easing beside `transitionDurationVar` and `easingVar`, and stand in when the variable is gone. `resolveTransition` reads the variables in the modes an instance is in. Copies bring the variables (`layerVariableIds`) and remap them (`prepareNodeTransfer`); `.fig` export renames them to the GUIDs it gives the variables.
- **Specs** (`spec.ts`). `behaviourFromSpec` and `behaviourToSpec` convert between the stored behaviour and a spec that names properties and slots, which is how every authoring surface except the panel writes it. Errors name what the component has.

## Authoring surfaces

All of them write the same model.

| Surface | Where | Notes |
|---|---|---|
| Behaviour section | `src/components/properties/component-properties/behaviour/`, `useBehaviour` and `useListingRole` in `packages/vue` | Binds by id; Core's editor actions (`setBehaviour`, `addBehaviourText`, `addBehaviourVariant`, `addBehaviourPart`) create what is missing in one undo step. A layer of a menu's or select's listing gets a **Role** field instead, which `setListingPart` writes. |
| `openpencil` scripting API | `packages/core/src/openpencil-api/` | The `openpencil` global next to `figma` in every script runner, through `compileScript`. |
| Tools | `packages/core/src/tools/create/behaviours.ts` | `set_behaviour`, `get_behaviour`, `create_slot`, `set_listing_role`, built on the `openpencil` API. |
| Design JSX | `packages/design-jsx/src/behaviours/` | Reka-named elements (`Switch.Root`, `Switch.Thumb`) render and export components with behaviours. |

## Preview islands

Preview is a per-pane canvas view (`EditorViewState.canvasView`, `{ id: 'play', revision }`). It runs controls as real components; it never simulates them on the canvas. How the editor behaves in a view comes from its profile (`resolveEditorProfile` in `packages/core/src/editor/views/`): the pointer only pans, only shortcuts that switch or leave the view run, the canvas draws no editing chrome, a lone previewing pane hides the panels, and Escape returns to editing. Front ends read those values rather than the view's id.

1. **Islands.** `playIslandRoots` (Core) picks the top-level layers of the page that hold an instance with a behaviour. The renderer skips them while the pane previews, and `PlayIslands` (`packages/vue/src/canvas/islands/`) mounts one island per root, laid over the canvas at the pan and zoom of the canvas's last drawn frame, so the islands never run ahead of a canvas still catching up while panning and zooming.
2. **Shadow DOM.** Each island renders into its own shadow root: app CSS does not reach in, island CSS does not leak out, fonts already loaded by the app apply, and the island moves with the canvas in the same frame. Wheel gestures over an island are passed to the canvas.
3. **State to design.** An island keeps each control's state (values, choice, number, typed text, hover, pressed, focus). Core's `resolvePlayState` copies the island's layers into a private graph and shows each instance in its state: the matching variant, boolean properties, and layers a control reveals, such as tab panels. The copy comes from the page extractor history and export use (`extractPageContext`), with every variant of each instance's set so it can switch, and the document's variables and images shared rather than copied, since a state never changes them. The document is never changed.
4. **Design to DOM.** The private graph is projected to DOM through `@open-pencil/dom-css`, the same projection HTML export uses, so island fidelity and export fidelity improve together.
5. **DOM to Reka.** Each projected layer has a role: a control's root, a part, a group's item, a tab trigger or panel, an item of a menu's or select's content (`option`, with the words it reads), a group, label, or separator among those items (`listing`: not focusable, never chosen, a separator's and a group's ARIA role, a group named by its label), or a text input. A tab list's triggers may be instances of a component with the `tab` behaviour: such a trigger keeps the trigger role and carries its own control, which the tabs turn on and off as a group turns its items, so its selected variant follows the choice, and which disables the trigger while it is drawn disabled. `behaviourControls` and `controlRoles` in `@open-pencil/dom-css` (`packages/dom-css/src/behaviours/`) assign them, so code export reads the same roles. Roles wrap the layer in its Reka UI primitive with `asChild`, so Reka renders through the designed element. Typing, focus, keyboard navigation, and accessibility are the browser's and Reka's.

Overlays (`OVERLAY_KINDS`: popover, tooltip, hover card, dropdown menu, select, dialog) open their content where the Open variant draws it, beside the trigger and outside the component, rather than through Reka's floating layer, which cannot follow the canvas's pan and zoom in a shadow root (`packages/vue/src/canvas/islands/controls/overlays.ts`). The trigger opens the content on a press, or while hovered or focused for a tooltip and a hover card; Escape pressed in the overlay and a press outside it close it, and the editor's shortcuts leave keys pressed in an open one to it (`data-island-overlay`). Choosing an item of a menu's or select's content closes it, and a select takes the chosen item's text as its value. Code export puts the renderless trigger on the button the trigger frame holds alone, which Reka and Radix focus again on close, and otherwise renders the frame as a native button, so Enter and Space open it; a dialog's optional title and description name its content. A menu's or a select's groups, labels, and separators export as Reka's and Radix's `Group`, `Label`, and `Separator`, with a group's items still items; a select's label outside a group stays the design's element, since Radix's `Select.Label` must be in a `Select.Group`. An open dialog keeps focus (Reka's `FocusScope`), and the island lays a backdrop over its own frame, and only it, under the dialog's content.

A control with a transition gives every layer of its instance its `transition`, resolved for the instance (`islandTransitions` in `packages/vue/src/canvas/islands/transition.ts`); a layer keeps its element through a state change, so its new style eases in. Islands drop transitions while the OS asks for reduced motion or the page sets `data-motion="off"`, and give a spring a nearby `cubic-bezier()` where the browser lacks `linear()`.

Controls and DOM keys use layer paths (names below the island root), not node ids: a variant switch rebuilds an instance's layers with new ids, and a stable path keeps the DOM in place, including a focused input.

## Code export

Export reads the same model as preview. `behaviourArgs` gives a component set its props: a boolean value drawn by an on/off variant property becomes `checked`, `pressed`, `open`, `disabled`, or `invalid`. `invalid` sets `data-invalid` on the root and `aria-invalid` on the control a person fills in: a field's input, or else the root.

`stateStyles` merges a set's variants into one markup tree, matching layers by layer path:

- The rest variant is the base. Each other variant becomes a rule holding only what it changes, under conditions on the control's root.
- The conditions are the attributes Reka and Radix set, `data-state` and `data-disabled`; `data-invalid`, which the generated component sets from `invalid`; the browser's `:hover`, `:active`, and `:focus-visible`; and a `data-*` attribute for any other variant property, which the generated component sets from its prop. One states property shows one value at a time, so when it draws invalid, focus and the pointer leave an invalid control's look alone, and disabled wins over invalid; preview shows the states in the same order.
- Layers only some variants draw stay in the tree, hidden where absent, and a label that reads differently is a layer per state. A combination the set doesn't draw combines from its parts, and a drawn combination keeps only what its parts don't already give.

- A behaviour's transition goes on every layer some state changes, as `transition-property: all` with its duration and timing function; a variable is written as its token with the value as fallback (`behaviourTransitionCSS` in `packages/dom-css/src/behaviours/transition.ts`), so exported components play the same with or without a token stylesheet.

`stateStylesToCSS` writes the result as a stylesheet with a readable class per layer. `stateStylesToTailwind` writes it as utilities behind state variants, with a named group per control so a control nested in another reacts only to its own root.

## Adding a kind or a part

1. Add the kind to `BEHAVIOUR_KINDS` and its contract to `BEHAVIOUR_CONTRACTS` in scene-graph; part ids follow Reka's part names.
2. Map it in preview: its root and parts in `packages/vue/src/canvas/islands/controls/`, with the Reka primitives it uses.
3. Name its elements in design JSX: `REKA_ELEMENTS` in `packages/design-jsx/src/behaviours/index.ts` and the export's root table in `behaviours/export.ts`.
4. Label it in the Behaviour section (`labels.ts`) and translate the strings.
5. Cover the model and spec in scene-graph tests, preview in `tests/e2e/components/behaviours.spec.ts`, and JSX in `packages/core/tests/design-jsx/behaviours.test.ts`.
