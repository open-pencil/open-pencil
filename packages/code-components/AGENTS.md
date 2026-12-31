# Code components

How a Vue or React component gets onto the canvas: a host frame mounts it, reads what it rendered, and answers the editor. The editor's built-in host (`src/app/code/components/host`) compiles a single file in a sandboxed frame; a project's host is a page its own dev server serves, which mounts the project's modules.

- A component, its props, slot boxes, and the module and name it is exported by are the scene graph's entities (`@open-pencil/scene-graph/code-components`); the protocol builds on their schemas and declares none of its own (`src/schema.ts`).
- Every message is declared once in `src/schema.ts`, and each side parses what it receives: a component's own script shares its host's page, so the editor takes from a render only the fields a read gives (`tests/schema.test.ts`).
- A frame answers only its parent window, and only from an origin its `accepts` allows; a project's page allows the hosted and desktop apps, pages this computer serves to itself, and the origins the plugin is given, since any site could otherwise frame a dev server and read what the project renders (`tests/project.test.ts`).
- A host mounts through a `FrameworkAdapter`, one module per framework (`src/frame/vue.ts`, `src/frame/react.ts`), and nothing outside those imports a framework: a project installs one of them, and its page loads only that adapter (`src/vite/index.ts`).
- A project's page imports modules of its own origin only (`projectModule` in `src/host/project.ts`).
- The plugin serves in development only and adds nothing to a build (`apply: 'serve'` in `src/vite/index.ts`).
- Verify a change to the plugin or the host page from packed tarballs installed in a project outside the workspace, with a cold `vite dev` (`AGENTS.md`, Package boundaries).
- A project's page says its components changed only after Vite's client applied the update (`vite:afterUpdate`), through a module the dev server transforms, since this package's own modules are pre-bundled and have no hot context (`startSource` in `src/vite/index.ts`); a page that loads again counts as a change on the editor's side (`src/page.ts`).
