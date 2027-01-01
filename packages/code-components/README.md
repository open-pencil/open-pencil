# @open-pencil/code-components

Puts a project's Vue and React components on [OpenPencil](https://openpencil.dev)'s canvas, rendered by the project itself: with its own framework, styles, and dependencies.

Add the plugin to the project's Vite config:

```ts
import vue from '@vitejs/plugin-vue'
import { defineConfig } from 'vite'

import { codeComponents } from '@open-pencil/code-components/vite'

export default defineConfig({ plugins: [vue(), codeComponents()] })
```

While the dev server runs, it serves a page at `/__open-pencil/code-components` that the editor frames. The editor asks it to mount a component by its module, such as `/src/components/Button.vue`, with props and slot content, and the page answers with what the component rendered: every element's computed style and box, which the editor turns into layers. The plugin does nothing in a build.

When a file of the project changes, the page tells the editor once the dev server has put the change in place, and the editor draws the project's components again.

| Option | What it does |
| --- | --- |
| `frameworks` | The frameworks the project's components are written for. Without it, each of Vue and React the project's `package.json` lists among its dependencies. |
| `editors` | Origins of editors the page answers besides the hosted web app, the desktop app, and pages this computer serves to itself, such as a self-hosted editor's. |
| `components` | Globs, from the project's root, of the modules the editor lists the components of: each module's default export, and each export whose name starts with a capital. Without it, every `.vue` file under `/src` for Vue and every `.jsx` and `.tsx` file there for React. |
| `setup` | A module of the project, such as `/src/code-components.ts`, that sets every component up as the project's own app does, and says which props the editor lists for a component. |
| `tsconfig` | The config file, from the project's root, whose compiler options the types of React components are read with. Without it `tsconfig.app.json`, else `tsconfig.json`. |

A component that needs what the app installs, such as a store, a router, or a theme provider, gets it from the setup module:

```ts
// src/code-components.ts
import type { VueSetup } from '@open-pencil/code-components/frame/vue'
import { createPinia } from 'pinia'

export const vue: VueSetup = (app) => {
  app.use(createPinia())
}
```

For React, export `react`, which takes each component's element and returns it under the app's providers (`ReactSetup` from `@open-pencil/code-components/frame/react`).

Both are also given what the page knows of the component: its `module`, the name the module exports it by (`export`), and whether it is shown `live` rather than rendered once to be read as layers. A page that reads the route it is on can be given a router at that route, here TanStack Router's, and animations can be held still for a read:

```tsx
export const react: ReactSetup = (component, { module, live }) => (
  <MotionConfig reducedMotion={live ? 'user' : 'always'}>
    <RouterContextProvider router={routerAt(module)}>{component}</RouterContextProvider>
  </MotionConfig>
)
```

### Props

The editor's panel lists the props a component declares. A Vue component declares them where it runs. A React component's are read from its TypeScript types, when the project has TypeScript installed: `size?: 'sm' | 'lg'` is picked from its two values, a `string`, `number` or `boolean` is edited as one, and a default written in the component's parameters shows as the default. What the element or a library takes, such as every attribute of a `button`, is left out.

The setup module's `components` export says the rest, or says it otherwise, for a component named by its module, or by its module and the name it is exported by:

```ts
import type { ComponentsConfig } from '@open-pencil/code-components/schema'

export const components: ComponentsConfig = {
  '/src/components/ProfileCard.tsx': {
    props: {
      name: { type: 'string', default: 'Ada Lovelace' },
      plan: { options: ['free', 'pro'], default: 'pro' }
    }
  },
  '/src/components/ui/card.tsx#CardTitle': {
    props: { title: { type: 'string', required: true } }
  }
}
```

A `default` is what the component renders with on the canvas until the prop is set there, so a component that shows nothing without props is placed with something to see.

The comment written before a React prop's type says how the panel shows and edits it. Its text is the prop's description, shown on hovering its name, and its tags, each on a line of its own, say the rest:

```tsx
type SwatchProps = {
  /**
   * The colour of the border
   * @control color
   * @label Accent colour
   */
  accent?: string
  /**
   * @min 0
   * @max 64
   * @step 4
   * @unit px
   */
  gap?: number
  /**
   * @option sm Small
   * @option lg Large
   */
  size?: 'sm' | 'lg'
  /** @placeholder Type a title */
  title?: string
}
```

- `@control color` edits a string as a colour. A picked colour is given as CSS, such as `#E63366`, and one of the document's colour variables as its custom property with the colour it has now to fall back to, such as `var(--color-brand, #E63366)`, so the project's own styles answer where they define it. Use the value in styles as it is.
- `@label` names the prop in the panel, and `@placeholder` is what an empty text field shows.
- `@min`, `@max` and `@step` bound and step a number field, and `@unit` is shown after the number; the component still takes a number.
- `@option` names an option, written as the value and then its name; a value with spaces goes in quotes, as `@option "extra large" Largest`.

A project says the same of any component, a Vue one included, in `components`, as `control`, `label`, `description`, `placeholder`, `min`, `max`, `step`, `unit` and `optionLabels`:

```ts
'/src/components/Swatch.vue': {
  props: {
    accent: { control: 'color', label: 'Accent colour' },
    size: { options: ['sm', 'lg'], optionLabels: { sm: 'Small', lg: 'Large' } }
  }
}
```

The page answers only those editors: another site that framed the dev server would get no reply.

The package also holds the protocol itself, for a host of another kind: `createComponentHost` is the editor's side, `serveComponentHost` from `@open-pencil/code-components/frame` the frame's, with `vueAdapter` and `reactAdapter` under `frame/vue` and `frame/react`.
