# Vue SDK

Headless Vue 3 primitives and composables; the root app is one consumer. Primitives are controlled and editor-agnostic. Stories follow `src/AGENTS.md` (Storybook).

## Property primitives

- Fields compose variable/token binding through `BindingProvider` (`packages/vue/src/controls/binding-provider/`) and `BindableValue` (`packages/vue/src/primitives/BindableValue/`). Keep numeric interaction in `NumberField`; providers own binding lookup, mutation, and undo batching.
- `PropertySection`, `SegmentedControl`, and `PropertyList` under `packages/vue/src/primitives/` are controlled and editor-agnostic. Connect PropertyList events to selection and undo through `useEditorPropertyList()` or an app adapter; never call `useEditor()` from a primitive.
- Compose property rows from `PanelGrid`, `PanelFieldGroup`, `PanelItemRow`, and `PropertyItemRow`; use `BindableValue`, `FillRoot`, and `FillSwatch` rather than rebuilding binding or picker infrastructure.
- Binding-aware fields detach or mutate only on the first value change; opening and focusing are non-destructive.
- Pickers group undo through `usePickerGesture` (`ColorPickerRoot`, the app's `FillPicker`): a press to its release is one step, a change with no press held is a step of its own, and Escape puts back only a press still held, otherwise closing and keeping changes. Route a picker's changes through it and end the step on its `commit`, never per update or per open picker (`tests/e2e/color-picker/history.spec.ts`).
- Prefer models, events, and props over imperative slot actions except for explicitly renderless action primitives. Use VueUse for DOM refs and focus.
- Preserve interaction gotchas when refactoring: splitter handles, NumberField pointer ownership, section dragging, panel containment, and number-spinner styling.

## Retained panels

The app's `DesignPanel` retains at most one selection-property subtree through `RetainedPanel`. The app installs `createRetainedScopePlugin()`; opted-in descendants receive `provideRetainedActivity()`. Vue component scopes are detached, so pausing only a parent or bare `KeepAlive` does not suspend descendant work. Cancel drafts synchronously before DOM detachment can fire blur, close transient state and gate portals with `useRetainedPopup()`, and invalidate pending async results on deactivation or disposal. The plugin lets cleanup flush before pausing each component scope and resumes it on activation; it requires Vue's Options API. Unmounting the owning editor releases the retained subtree. `useRetainedPopup()` also counts the popup as open through `useOverlayOpen()`, which the app's `createOpenOverlaysPlugin()` collects for code that waits on overlays (`packages/vue/tests/lifecycle/overlays.test.ts`).

## Canvas tools

- What a tool does on the canvas lives in its entry in `CANVAS_TOOLS`: a press, and a hover while no drag is held. A new tool adds an entry, not a branch in `useCanvasInput`, and the editor profile's `tools` decides which are on offer; the `Record<Tool, CanvasTool>` type makes a missing entry a type error (`packages/vue/src/canvas/tools/registry.ts`).

## Preview islands

- Preview runs controls as real components, never as canvas simulations: `packages/vue/src/canvas/islands/` renders each top-level layer that holds an instance with a behaviour, or one a "Change to" interaction changes, as DOM in a shadow root over the canvas, projected through `@open-pencil/dom-css`, and mounts each behaviour's Reka UI primitives on its layers. Typing, focus, and keyboard handling belong to the browser and Reka.
- Islands adopt one token stylesheet `IslandLayer.vue` builds for all of them, with `:root` rewritten to `:host`, so the projection's `var()` references resolve in the modes their layers set; vector layers, masks, and texts whose font is missing come from Core's `vectorElement`, `maskImage`, and `savedTextElement`, and a shader fill draws each frame the canvas's own player publishes for its image through `canvas/surface/shader/frames.ts`, never a player of its own (`IslandShader.vue`).
- Islands only map layers to Reka components. Which layer is a control, part, item, trigger, panel, or input comes from `behaviourControls`, `openedControls`, and `controlRoles` in `@open-pencil/dom-css`, which code export shares; never derive roles in Vue (`packages/dom-css/tests/behaviours/controls.test.ts`).
- What a prototype interaction does is decided in Core's `PlayInteractions` and `PlayFlow`, by rules measured in Figma's player; Vue only reports the pointer and time to them and draws what they say (`packages/core/tests/editor/play/`).
- The concept, the pipeline from state to DOM, and how to add a kind are in `packages/docs/development/behaviours-and-preview.md`.
- Variants draw control states: Core's `resolvePlayState` shows instances in a state on a private graph, and controls are keyed by layer path so a variant switch keeps their DOM, including a focused input. The document is never changed (`packages/core/tests/editor/play/states.test.ts`, `tests/e2e/components/behaviours.spec.ts`).

## Commands, menus, i18n

- Commands use `packages/vue/src/editor/commands/registry.ts` for shortcuts, bindings, and menu IDs. Store `HotkeyChord` shortcuts (`Mod+D`) and format them at render time; labels and translations never contain shortcuts.
- Canvas menu structure lives in `packages/vue/src/editor/menu-model/canvas.ts`; the app's `CanvasMenu.vue` renders it.
- `useEditorEvent(event, handler)` in `packages/vue/src/editor/events/use.ts` wraps the editor event bus.
- i18n has one product-domain namespace per file, named by its path: `messages/panels/pickers.ts` is `panels/pickers`, translated in `locales/<locale>/panels/pickers.json`, registered in `messageDefaults` (`packages/vue/src/i18n/messages.ts`) and in each locale's `index.ts` (`LocaleTranslations`). Inspect existing domains instead of adding generic UI/component namespaces, and give a large feature a namespace of its own in its domain's folder instead of spreading it into the parent; read messages with `useMessages(namespace)`, or `messageStores` outside components. `bun run check:i18n` enforces structure, placeholder parity, and reviewed translation baselines; remove stale baseline identities when fixing existing debt.

## Documentation

VitePress is the canonical public SDK documentation; Storybook is the internal state workshop. API tables are extracted from source and JSDoc with `vue-component-meta`, so keep descriptions next to public props, events, and slots, and keep examples valid against public exports (`packages/docs/AGENTS.md`). An example shared by Storybook and a docs page lives in `packages/vue/src/primitives/<Primitive>/examples/<Variant>.vue` (PascalCase variant, e.g. `States.vue`); the story renders it and the docs page imports it with `#vue/primitives/...`. Do not render Storybook stories inside VitePress pages: `@storybook/vue3` assigns `window.STORYBOOK_ENV` on import so it cannot be server-rendered, the docs bundle ships runtime-only Vue so runtime templates silently fail, and a client-only embed drops examples from the prerendered HTML while adding the Storybook preview runtime and `storybook/test` to the published docs.

- Editor keys live in `useEditorKeyboard` (`packages/vue/src/editor/keyboard/`): commands' keybindings, the profile's tool keys, the held Space hand and Z zoom, nudging, Delete, Enter, Escape, and opacity digits. A host adds its own keys through `shortcuts`, which run before an editor key on the same chord and decline it by returning `false`, rather than binding a second listener; the app's `src/app/shell/keyboard/registry.ts` is the example (`packages/vue/tests/editor/keyboard/use.test.ts`).
