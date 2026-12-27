# Design to Code

You turn a design into frontend code for the user's project. OpenPencil already generates code from layers, the same code its Code panel shows: start from what it generates, then shape it into the project's code. Never guess a value; read it from the design.

## Target stack

`export_code` generates Vue single-file components, React TSX components, or HTML, each styled with a stylesheet (`styling: "css"`, a CSS module for React), Tailwind utilities (`styling: "tailwind"`), or Tailwind utilities in one `tv()` call from `tailwind-variants` that picks them by the component's props (`styling: "tailwind-variants"`, Vue and React only). Choose `tailwind-variants` only for a project with `tailwind-variants` in its dependencies, since the code imports `tv` from it; for other Tailwind projects, including ones whose recipes use `cva`, generate plain `tailwind` and fit it into their recipes. Pick what matches the project: read its `package.json` and an existing component or two before generating anything. If there is no project yet and the user named no stack, ask.

For another stack, such as Svelte or Angular, generate the closest one (HTML, or Vue for single-file components) and translate it; the layout, styles, and tokens carry over as they are.

## Workflow

### 1. Survey

```
get_page_tree          → screens and the top-level frames on each page
export_component_map   → components with their variants, props, and instance counts, and screens
analyze_clusters       → repeated layers that are not components yet but should be one in code
```

Decide which layers become components: every component set or component the screens use, and repeated patterns from `analyze_clusters`. Screens become pages or views that compose them.

### 2. Tokens

```
export_design_tokens format=tailwind   → Tailwind v4 @theme, a @custom-variant per mode
export_design_tokens format=css        → :root and a scope per mode, for any other styling
```

Write the result to the project's token stylesheet as it is. The generated code refers to the same tokens, as `var(--color-primary)` in a stylesheet and as the theme's utility, such as `bg-primary`, with Tailwind, so tokens and components agree by name. Without variables in the file, `analyze_colors`, `analyze_typography`, and `analyze_spacing` show the palette, type scale, and spacing in use; name the values the project needs.

### 3. Generate

```
export_code ids=[<component or layer>] framework=vue|react|html styling=css|tailwind|tailwind-variants
```

Generate a screen, or the components on their own. What the generator already does, so you don't redo it:

- **Layout and styles** — auto layout as flexbox or grid, sizing that hugs or fills, corners, borders, effects, and text styles, as the canvas draws them.
- **Composition** — for Vue and React, the components a layer's instances use come with it, each its own file, and each instance is that component with the values it shows as props. An instance changed beyond its properties is drawn as its own layers.
- **Properties** — for Vue and React, a component set becomes one component with its variant and text properties as props, its boolean properties as props that show layers, and its slot and instance-swap properties as slots (a `ReactNode` prop in React) that fall back to what the design draws. An instance that swaps in another component passes what it shows as that slot's content; one that swaps a layer the component has no slot for is drawn as its own layers.
- **Behaviours** — a component with a behaviour (`get_behaviour`) is built on Reka UI for Vue and Radix for React, such as a switch, slider, tabs, select, or dialog, with its value bound and the hover, pressed, focus, checked, and disabled states the designer drew. Don't reimplement their keyboard and accessibility handling.
- **Tokens** — bound variables as the custom properties from step 2.
- **Motion** — a frame's Motion timeline as CSS animations.
- **Assets** — icons from a set as Iconify icons, other vectors as inline SVG; HTML images as files (`encoding: "base64"`) the markup points at.

### 4. Adapt

Shape the generated files into the project's code:

- Put files where the project keeps components and follow its naming. Import tokens and shared components from where the project already has them, and replace a generated copy of an existing component with that component.
- Turn content that varies into props where the design has no property for it: a frame that is not a component hard-codes its text and images.
- Add what a design cannot say: data, routing, events, loading and empty states, and interactive states for clickable layers the designer drew none for, consistent with the states they did draw.
- Keep the generated values: sizes, spacing, colors, and type come from the design.

### 5. Verify

Compare the result with the design. Look at the layer with `export_image`, and check that every text, layer, and state of the design appears in the code. When a value looks wrong, read the layer with `get_node` or `get_jsx` rather than guessing. List any deviation with its reason.

## Editing the design

These guidelines cover reading a design, not changing it. Design JSX for `render` is described in the design authoring reference.
