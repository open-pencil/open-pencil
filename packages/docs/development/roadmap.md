---
title: Roadmap
description: OpenPencil product roadmap and Figma compatibility tracking.
---

# Roadmap

OpenPencil is moving toward production-grade Figma compatibility while keeping design documents programmable, local-first, and fast on large files.

It is also the first building block of a larger open-source platform for building products with agents, from the first design through code and deployment to the data that decides what to change next. [What I’ve been building this year](https://dannote.net/writing/what-ive-been-building-this-year/) explains how the pieces fit together.

::: info
OpenPencil moves fast, so parts of this page may be out of date. The [changelog](https://github.com/open-pencil/open-pencil/blob/master/CHANGELOG.md) and [releases](https://github.com/open-pencil/open-pencil/releases) show what has shipped.
:::

## Current focus

- Improve `.fig` import/export fidelity against real Figma files and Figma's own rendering, toward full compatibility.
- Make OpenPencil Cloud dependable for teams: sync, rooms, sharing, version history, billing, and self-hosted operation that recover from interrupted writes, expired credentials, and provider failures.
- Keep large design systems responsive in the browser and desktop app, with a faster renderer written in Rust.
- Bring code components into the editor: import, preview, and edit components directly from React and Vue projects.
- Refresh the interface with a more modern look and themes.
- Give agents a space to brainstorm and iterate on designs: collect references, draft alternatives side by side, compare them, and refine the one you choose.
- Send webhooks for workspace, document, membership, comment, and version events.
- Take presentations further: templates and themes, and presenting live in a Cloud room.
- Add design services to OpenPencil Cloud, paid from a plan's credits: image and SVG generation shipped in v0.18.0, and design references and other context for agents come next.
- Treat the scene graph as a programmable design document: every important read, write, export, diff, and validation operation should be reachable through UI, CLI, MCP, and SDK surfaces.
- Keep local files and local-first workflows first-class beside OpenPencil Cloud and self-hosted servers.

## Recently delivered

v0.19.0 (December 2026) shipped Lottie import and export with editable keyframes, DESIGN.md design systems kept in step with the document's variables and text styles, a Plan mode for the AI chat that writes its plan as a spec on the canvas, image generation on a ChatGPT plan, a component browser with a playground for variants, properties, and slots, libraries that are simply the files that publish them, layers sized relative to their parent or the viewport, number tokens from CSS `calc()`, skew and isometric faces, find and replace, and much faster opening, saving, and panning on huge pages.

v0.18.0 (December 2026) shipped:

- Slide decks: Figma Slides files (`.deck`) open, edit, and save, with a filmstrip, speaker notes, slide transitions and builds, a presenter's window, and export to PDF, PowerPoint, and a standalone HTML page that presents itself.
- Motion: Figma's keyframes, timelines, and presets, edited in a timeline under the canvas, played when presenting, and exported as CSS keyframes or Motion code in React and Vue components.
- Specs: Markdown documents on the canvas.
- Sketch files, with symbols, shared styles, colour variables, and Smart Layout, and pasting from Sketch in the macOS app.
- Display P3 documents, drawn, blended, and exported in their color profile.
- Libraries on OpenPencil Cloud and from the community gallery, starting with shadcn/ui, with styles and variables usable on their own.
- ChatGPT, Claude, Grok, and coding agents connected to Cloud over OAuth and MCP, also without an account, and shared documents embedded in other sites.
- Shader effects, mesh gradient fills, popover, select, and dialog behaviours, easing and timing variables, checklists, a canvas minimap, and a Korean interface.

v0.17.0 (November 2026) shipped OpenPencil Cloud with a self-hosted server, boards saved as `.jam`, web pages opened from a URL as layers, Agent Skills and subagents, variable formulas, variable fonts with Material Symbols and SF Symbols, Figma's glass, progressive blur, noise, and texture effects, image adjustments, the Scale tool, and a much faster canvas with auto layout on Taffy and PDF export through Skia.

v0.16.0 (October 2026) shipped comments, shared rooms with voice calls, slots, component properties and behaviours with a live preview, shader fills, the Lint tab, variable modes on layers, the pencil tool, W3C design tokens, and Vue and React code in the Code tab.

See the [changelog](https://github.com/open-pencil/open-pencil/blob/master/CHANGELOG.md) for everything in each release.

## Near-term work

### Presentations

Decks, presenting with a presenter's window, slide transitions and animations, Figma Slides files, and PDF, PowerPoint, and HTML export shipped in v0.18.0 ([Slides](/user-guide/slides)). Still to come:

- Templates and themes.
- Live presenting in a Cloud room with a follow mode for the audience.

### Website import

- Bring pages opened from a URL closer to the browser: text that wraps around floats, scaled elements, and the layout differences still measured against real sites.
- Open a page at several window sizes at once, Desktop, Tablet, and Mobile, as frames side by side ([#107](https://github.com/open-pencil/open-pencil/issues/107)).
- Open more sites in the browser app, which today opens only sites that allow it; the desktop app and `openpencil import` open any address.

### Figma fidelity

- Preserve and round-trip more Figma metadata safely.
- Add visual regression coverage for full multi-page `.fig` documents. `bun tools/generate/visual-oracles/src/cli.ts export-fixtures` exports current smoke fixture pages to `/tmp` for manual comparison without committing large images; `tests/fixtures/figma-oracles/visual-comparison-report.json` records the current Figma-vs-OpenPencil oracle diff findings.
- Close high-impact renderer gaps: remaining mask edge cases, blend isolation, and pattern fills.
- Improve boolean operation editing/export now that imported Figma `BOOLEAN_OPERATION` nodes remain boolean operations.

### Editor depth

- Complete variable inspector coverage for common numeric/text/layout fields.
- Extend component and instance authoring with deeper override inspection.
- Treat variables, styles, components, and libraries as governed design-system assets with proposal, review, publish, update, migration, and conformance workflows.
- Complete layout-grid style parity beyond existing grid geometry controls and editable page/frame guides.
- Expand vector editing workflows without regressing imported vector fidelity.

### Reliability and international text

- Make desktop automation recover from orphaned processes and renderer crashes without manual cleanup.
- Surface provider, model-budget, renderer, and automation failures with actionable recovery paths instead of silent stalls.
- Broaden right-to-left, CJK, and mixed-script visual fixtures beyond Arabic.
- Build a portable-font strategy for reproducible documents across machines, including curated redistributable fonts, embedded or linked document fonts, and licensing metadata ([#502](https://github.com/open-pencil/open-pencil/issues/502), [#503](https://github.com/open-pencil/open-pencil/issues/503)).

### Cloud and self-hosting

- Documented webhooks for workspace, document, membership, comment, and version events.
- Enterprise identity through standard OIDC/SSO and service accounts.
- More advanced ways to organize large projects and component libraries: workspace projects, folders, templates, and search, while preserving stable document identity.
- Retention controls, audit logs, and data-residency options for Cloud and self-hosted servers.
- Guided self-hosted upgrades, backups, and health monitoring.
- Let documents move between device-only, OpenPencil Cloud, self-hosted, and user-owned storage without losing identity or history.
- Keep bring-your-own-key AI available beside OpenPencil services' credits, for Cloud and self-hosted users alike.

### Agent workflows

- Work with agents the way you would with a designer, in a space to brainstorm and iterate: collect references, draft alternatives side by side, compare them, and keep refining the one you choose.
- Polish the official `SKILL.md` guidance for OpenPencil so agents use the full inspect → act → render/measure → compare → iterate loop instead of relying on one-shot prompting.
- Publish tested AI workflow recipes for common tasks: create from prompt, edit a selected design, compare against a screenshot or Figma reference, fix visual regressions, extract tokens, and batch-migrate files.
- Make structured node-tree diffs a first-class, Git-friendly review artifact for UI, CLI, MCP, SDK, and CI edits instead of relying only on screenshot comparisons, as the base of advanced design versioning with branches and merges in Git.
- Expand design lint findings with expected/actual evidence and safe autofixes; measure rule precision before enabling lint rules as blocking gates.
- Keep MCP, CLI, and SDK operations aligned so agent skills can run the same workflow in desktop, browser, CI, or headless file mode.

### Tooling and API parity

- Maintain a public tool/API reference that maps editor operations to CLI commands, MCP tools, SDK APIs, and Figma Plugin API-compatible eval usage.
- Add coverage tests that detect when a core editor capability exists in the UI but is missing from CLI/MCP/SDK, or vice versa.
- Make `.pen` a first-class editable save target across app, CLI, MCP, and SDK workflows rather than an import-only or automation-specific format.
- Code components: import, preview, and edit components directly from React and Vue projects.
- Extend HTML, CSS, Tailwind, and JSX support toward component-aware design↔code updates that preserve intentional code structure instead of regenerating whole files.
- Provide an adapter contract for additional design sources such as Stitch and Pixso, prioritizing formats with documented or testable semantics over brittle UI scraping.

### iOS and Android companion apps

- Open Cloud and local documents, view and present them, follow a room live, reply to comments and mentions, and get the notifications the desktop app sends, such as an agent waiting for permission.

### Performance and scale

- Keep canvas navigation and editing responsive on the largest design systems.
- A faster renderer written in Rust.
- Better renderer profiling surfaces for slow nodes, effects, masks, and imported files.

## Later

### Mobile

- Mirror the desktop selection or a frame on a phone, as a device preview while designing for mobile.
- Design on phones and tablets: the editor on Android (in progress, [#1593](https://github.com/open-pencil/open-pencil/pull/1593)) and iPadOS, with touch and pencil input, panels laid out for small screens, and saving through the system's document picker.
- Share the editor, document model, and Cloud client with the desktop and web apps through Tauri's mobile targets rather than building a separate native editor.

### SDK and editor extensions

- Expand the documented Vue SDK and core package platform with complete example applications for custom editor shells, embedded design surfaces, and automation-specific UIs.
- Ship an official VS Code/Cursor extension ([#81](https://github.com/open-pencil/open-pencil/issues/81)) for previewing and opening `.fig`/`.pen` documents, connecting to the running editor, invoking CLI/MCP workflows, and handing selections between code and canvas.
- Define public API stability and migration expectations across the reusable npm packages.
- Svelte support beside React and Vue for components and code export.

### Product depth

- Advanced prototyping: flows between screens with triggers, state, and logic, toward a prototype that is the working app, with AI/JSX-authorable interaction definitions, on top of the component behaviours, overlays, and transitions preview already runs.
- Motion: 3D animation, your own reusable animation presets, and timelines that play from prototype interactions and drive shader inputs. Keyframes, timelines, Figma's presets, easing, playback, and export shipped in v0.18.0 ([Motion](/user-guide/motion)).
- Interactive shader layers: animated, pointer-reactive generative backgrounds as layers, with deterministic raster export.
- Tables and data grids: structured rows, columns, headers, resizing, merged cells, and normal scene nodes inside cells.
- Platform polish: Windows code signing and PWA support.

## Non-goals

- Mandatory accounts or a cloud-only document model. OpenPencil Cloud, self-hosted backends, and user-owned remote storage must remain optional alongside local files.
- A hosted service that requires OpenPencil to proxy users' AI provider keys: bring-your-own-key AI stays available, with OpenPencil services' credits as an option rather than the only path.
- Read-only automation surfaces that cannot modify documents.
- Feature work that sacrifices `.fig` import/export fidelity for convenience.

This section tracks OpenPencil's current compatibility with Figma Design features. It is based on Figma's public Help Center feature areas and the current OpenPencil scene graph, Kiwi import/export, CanvasKit renderer, UI panels, CLI, and MCP tools.

Legend:

- **✅ Supported** — implemented for common files and expected to work directly.
- **◐ Partial** — implemented for important cases, but missing parity, UI, or edge-case behavior.
- **↩ Round-trip only** — imported/preserved/exported for `.fig` fidelity, but not rendered or editable as a first-class OpenPencil feature.
- **— Not supported** — not currently modeled or intentionally out of scope.

Support tiers used for prioritization:

1. **Visual fidelity** — fields that change pixels in normal design exports. These get real Figma oracle fixtures, renderer tests, and visual metrics first.
2. **Round-trip fidelity** — fields that should survive read → write → Figma import but do not need OpenPencil UI/rendering yet. These need raw-preservation and invalidation tests.
3. **Product/runtime systems** — prototypes, Figma-hosted libraries, Dev Mode, CMS/AI, and media timelines. These stay schema-only or raw-preserved until OpenPencil has matching product concepts.
4. **Unsafe/internal metadata** — fields that can corrupt Figma import or overwrite user edits when stale. These are filtered or preserved only with fixture evidence.

## Official Figma feature areas

Figma's design documentation groups features into these areas:

- Layers, frames, groups, sections, shape layers, text, vectors, and boolean operations.
- Fills, gradients, images, patterns, blend modes, strokes, effects, corner radius, and corner smoothing.
- Auto layout: vertical, horizontal, wrap, grid, padding, gap, hug/fill/fixed/min/max, and ignore auto layout.
- Components, instances, variants, component properties, slots, libraries, and library updates.
- Variables: color, number, string, boolean, collections, modes, aliases, scopes, and prototype variables.
- Prototyping: flows, hotspots, triggers, actions, overlays, smart animate, easing, conditionals, expressions, and variable actions.
- Dev Mode: inspect, measurements, annotations, Code Connect, dev resources, ready-for-dev states, and Figma MCP.
- Collaboration/file workflows: comments, version history, thumbnails, branches, library publishing, and multiplayer metadata.

## Figma compatibility matrix

| Area                                                 | Import | Render | UI edit | Export round-trip | CLI/MCP | Notes                                                                                                                                                                                                                                                                                                                                            |
| ---------------------------------------------------- | -----: | -----: | ------: | ----------------: | ------: | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Pages / canvases                                     |     ✅ |     ✅ |      ✅ |                ✅ |      ✅ | Multi-page documents and per-page viewport are supported.                                                                                                                                                                                                                                                                                        |
| Frames                                               |     ✅ |     ✅ |      ✅ |                ✅ |      ✅ | Includes clipping and auto-layout container behavior.                                                                                                                                                                                                                                                                                            |
| Groups                                               |     ✅ |     ✅ |      ✅ |                ✅ |      ✅ | Grouping preserves visual positions.                                                                                                                                                                                                                                                                                                             |
| Sections                                             |     ✅ |     ✅ |      ✅ |                ✅ |      ✅ | Section rendering and title pills are OpenPencil-specific approximations.                                                                                                                                                                                                                                                                        |
| Rectangles / rounded rectangles                      |     ✅ |     ✅ |      ✅ |                ✅ |      ✅ | Per-corner radii and smoothed corners render for fills, strokes, clips, masks, and effects.                                                                                                                                                                                                                                                      |
| Ellipses / arcs                                      |     ✅ |     ✅ |       ◐ |                ✅ |      ✅ | `arcData` renders/exports; no full inspector controls.                                                                                                                                                                                                                                                                                           |
| Lines                                                |     ✅ |     ✅ |      ✅ |                ✅ |      ✅ | Stroke caps, joins, dashes, alignment, and miter limits render and have inspector controls.                                                                                                                                                                                                                                                      |
| Polygons / stars                                     |     ✅ |     ✅ |       ◐ |                ✅ |      ✅ | `pointCount` and `starInnerRadius` modeled.                                                                                                                                                                                                                                                                                                      |
| Text                                                 |     ✅ |     ✅ |      ✅ |                ✅ |      ✅ | Case, justification, vertical alignment, truncation/max lines, common OpenType features, and derived Figma glyph fallback are supported; uncommon typography metadata remains round-trip only.                                                                                                                                                   |
| Vectors / vector networks                            |     ✅ |     ✅ |       ◐ |                ✅ |      ✅ | Vector edit support exists; Figma Draw tools are not fully replicated.                                                                                                                                                                                                                                                                           |
| Boolean operations                                   |     ✅ |     ✅ |       ◐ |                ✅ |      ✅ | Figma `BOOLEAN_OPERATION` nodes import/export as boolean operations; inspector editing remains limited.                                                                                                                                                                                                                                          |
| Components                                           |     ✅ |     ✅ |       ◐ |                ✅ |      ✅ | Component metadata, descriptions, links, and publish fields mostly round-trip.                                                                                                                                                                                                                                                                   |
| Component sets / variants                            |     ✅ |     ✅ |       ◐ |                ✅ |      ✅ | Multidimensional variant definitions and common instance properties are editable; broader Figma-specific property parity remains incomplete.                                                                                                                                                                                                     |
| Instances / overrides                                |     ✅ |     ✅ |       ◐ |                ✅ |      ✅ | Component-property refs and typed assignments are modeled and editable; raw symbol overrides and derived data remain preserved for fidelity.                                                                                                                                                                                                     |
| Slots                                                |     ✅ |     ✅ |      ✅ |                ✅ |      ✅ | Slot properties, settings, and instance slot content import, render, and round-trip. The editor creates, configures, and removes slots on main components and fills them in instances; scripts do the same through `createSlot()`, `resetSlot()`, and `limitViolations`.                                                                         |
| Connectors                                           |     ✅ |     ✅ |      ✅ |                ✅ |      ✅ | Drawn, edited, and saved on boards as FigJam's connectors, in `.jam` files Figma reads.                                                                                                                                                                                                                                                          |
| Shape-with-text / FigJam shapes                      |     ✅ |     ✅ |      ✅ |                ✅ |      ✅ | Sticky notes, shapes, and sections on boards, saved in `.jam` files Figma reads.                                                                                                                                                                                                                                                                 |
| Slices                                               |      ◐ |      — |       ◐ |                 ◐ |      ✅ | Slice-like export regions exist via tooling, not as true Figma slice nodes.                                                                                                                                                                                                                                                                      |
| Slides decks                                         |     ✅ |     ✅ |      ✅ |                ✅ |      ✅ | `.deck` files open, edit, present, and save with their sections, notes, skipped slides, transitions, and builds.                                                                                                                                                                                                                                 |
| Code / CMS / Buzz node families                      |      ↩ |      — |       — |                 ↩ |       — | Current Kiwi schema recognizes many newer Figma node families (`TABLE`, `CODE_COMPONENT`, `CMS_RICH_TEXT`, `REPEATER`, `WEBPAGE`, etc.), but OpenPencil only preserves/round-trips them where safe; they are not first-class scene nodes.                                                                                                        |
| Solid fills                                          |     ✅ |     ✅ |      ✅ |                ✅ |      ✅ | Color variables supported for common fill cases.                                                                                                                                                                                                                                                                                                 |
| Gradients                                            |     ✅ |     ✅ |      ✅ |                ✅ |      ✅ | Linear/radial/angular/diamond support; Figma edge cases may differ.                                                                                                                                                                                                                                                                              |
| Image fills                                          |     ✅ |     ✅ |       ◐ |                ✅ |      ✅ | Fill/fit/crop/tile support exists; imported crop/tile affine transforms are applied, but exact Figma parity is still partial. Adjustments (exposure, contrast, saturation, temperature, tint, highlights, shadows) round-trip, draw, and have sliders in the fill picker.                                                                        |
| Pattern / noise / custom fills                       |     ✅ |      ◐ |       — |                ✅ |       — | Schema metadata imports/exports; Figma pattern fills with a referenced source node render as repeated source tiles with scale, spacing, alignment, and basic hex offsets. Noise/custom paints still render with a solid fallback pending real paint payload samples; Figma-authored noise/texture/glass effect payloads are captured separately. |
| Video/GIF/media fills                                |      ↩ |      — |       — |                 ↩ |       — | Kiwi schema includes media paint/export enums, but OpenPencil has no video/GIF playback or media layer support.                                                                                                                                                                                                                                  |
| Layer/fill/effect blend modes                        |     ✅ |      ◐ |      ✅ |                ✅ |      ✅ | Appearance, fill, and effect controls are exposed; Canvas applies common modes, while Figma isolation edge cases remain partial.                                                                                                                                                                                                                 |
| Opacity                                              |     ✅ |     ✅ |      ✅ |                ✅ |      ✅ | Node opacity uses save layers in the renderer.                                                                                                                                                                                                                                                                                                   |
| Strokes                                              |     ✅ |     ✅ |      ✅ |                ✅ |      ✅ | Weight, alignment, dashes, and side weights are supported.                                                                                                                                                                                                                                                                                       |
| Stroke caps / joins / miter limit                    |     ✅ |     ✅ |      ✅ |                ✅ |      ✅ | Inspector controls support mixed cap/join/miter editing; CanvasKit rendering and `.fig` roundtrips preserve miter limits.                                                                                                                                                                                                                        |
| Effects: shadows and blurs                           |     ✅ |     ✅ |      ✅ |                ✅ |      ✅ | `showShadowBehindNode` is rendered but not exposed in UI.                                                                                                                                                                                                                                                                                        |
| Effects: noise and texture                           |     ✅ |      ◐ |      ✅ |                ✅ |      ✅ | Noise draws with Figma's measured statistics, as its generator is not public: exact at grain size 1, close at larger sizes, darker than Figma's for large grains at partial density. SVG export matches Figma's own SVG.                                                                                                                         |
| Fill / stroke / effect styles                        |     ✅ |     ✅ |       ◐ |                ✅ |      ✅ | Imported local definitions are modeled and selectable with undo-safe detach; creating and publishing styles still needs a style manager.                                                                                                                                                                                                         |
| Corner radius                                        |     ✅ |     ✅ |      ✅ |                ✅ |      ✅ | Uniform and independent radii supported.                                                                                                                                                                                                                                                                                                         |
| Corner smoothing                                     |     ✅ |     ✅ |      ✅ |                ✅ |      ✅ | The inspector supports mixed smoothing percentages with undo; uniform and independent-radius corners render, while exact Figma parity still needs broader fixture tuning.                                                                                                                                                                        |
| Masks                                                |     ✅ |      ◐ |       — |                ✅ |      ✅ | Figma schema `mask`, `maskType`, and `maskIsOutline` fields import and export; common sibling alpha/vector/luminance mask stacks render, including consecutive mask layers. UI controls and deeper Figma edge cases remain incomplete.                                                                                                           |
| Auto layout: vertical/horizontal                     |     ✅ |     ✅ |      ✅ |                ✅ |      ✅ | Taffy-backed layout.                                                                                                                                                                                                                                                                                                                             |
| Auto layout: wrap                                    |     ✅ |     ✅ |      ✅ |                ✅ |      ✅ | UI toggle exists.                                                                                                                                                                                                                                                                                                                                |
| Auto layout: grid                                    |     ✅ |      ◐ |       ◐ |                ✅ |      ✅ | CSS-grid-like support is partial; newer schema fields for grid child alignment and auto tracks are not fully exposed.                                                                                                                                                                                                                            |
| Padding / gaps / alignment                           |     ✅ |     ✅ |      ✅ |                ✅ |      ✅ | Common flex controls are exposed.                                                                                                                                                                                                                                                                                                                |
| Hug / fill / fixed sizing                            |     ✅ |     ✅ |      ✅ |                ✅ |      ✅ | Min/max support is partial in UI.                                                                                                                                                                                                                                                                                                                |
| Ignore auto layout / absolute positioning            |     ✅ |     ✅ |       ◐ |                ✅ |      ✅ | Mode is modeled; UI coverage is partial.                                                                                                                                                                                                                                                                                                         |
| Strokes included in layout                           |     ✅ |      ◐ |       — |                ✅ |      ✅ | Stored/exported and used in layout paths, but no obvious panel control.                                                                                                                                                                                                                                                                          |
| Reverse z-index / align-content                      |     ✅ |      ◐ |       — |                ✅ |      ✅ | Modeled and exported; UI is limited.                                                                                                                                                                                                                                                                                                             |
| Constraints                                          |     ✅ |      ◐ |      ✅ |                ✅ |      ✅ | Horizontal and vertical pin, center, stretch, and scale modes are editable; imported edge-case parity remains partial.                                                                                                                                                                                                                           |
| Layout grids / guides                                |     ✅ |     ✅ |       ◐ |                ✅ |      ✅ | Layout-grid geometry and page/frame guides are editable, including guide creation, movement, duplication, transfer, and removal. Full grid-style management remains incomplete.                                                                                                                                                                  |
| Text styles                                          |     ✅ |     ✅ |       ◐ |                ✅ |      ✅ | Imported local text styles are modeled, selectable, and detachable; authoring and publishing style definitions still needs a style manager.                                                                                                                                                                                                      |
| Rich style runs                                      |     ✅ |     ✅ |       ◐ |                ✅ |      ✅ | Import/render/export support; editing mixed runs is partial.                                                                                                                                                                                                                                                                                     |
| Text auto resize                                     |     ✅ |     ✅ |       ◐ |                ✅ |      ✅ | Used by renderer/layout; UI does not expose every mode.                                                                                                                                                                                                                                                                                          |
| Text truncation / max lines                          |     ✅ |     ✅ |      ✅ |                ✅ |      ✅ | Ending truncation and maximum-line controls are available in the inspector.                                                                                                                                                                                                                                                                      |
| Text case                                            |     ✅ |      ◐ |      ✅ |                ✅ |      ✅ | Original, upper, lower, and title case are editable; broader render parity still needs fixtures.                                                                                                                                                                                                                                                 |
| Vertical text alignment                              |     ✅ |      ◐ |      ✅ |                ✅ |      ✅ | Top, center, and bottom alignment are editable; imported edge-case parity needs more coverage.                                                                                                                                                                                                                                                   |
| Justified text                                       |     ✅ |      ◐ |      ✅ |                ✅ |      ✅ | Justification is exposed in the typography inspector; render parity remains partial.                                                                                                                                                                                                                                                             |
| Font variations / OpenType features                  |     ✅ |     ✅ |       — |                ✅ |       — | Imported `fontVariations`, common ligature/caps/numeric OpenType fields, and raw `toggledOnOTFeatures` / `toggledOffOTFeatures` are applied to CanvasKit text styles and exported; UI controls are not exposed.                                                                                                                                  |
| Variables: collections/modes/aliases                 |     ✅ |      ◐ |       ◐ |                ✅ |      ✅ | Color/number/string/boolean/easing/timing model exists; inspector coverage is still incomplete.                                                                                                                                                                                                                                                  |
| Variables bound to fills/strokes                     |     ✅ |     ✅ |      ✅ |                ✅ |      ✅ | Common color bindings render and edit.                                                                                                                                                                                                                                                                                                           |
| Variables bound to text/layout/visibility/effects    |      ◐ |      ◐ |       ◐ |                 ◐ |      ✅ | Text content and numeric layout bindings resolve on read; colour, numeric, text, and visibility bindings also re-resolve when a variable or mode changes, font family ones do not. Effect bindings are not modelled.                                                                                                                             |
| Variables in prototypes / expressions / conditionals |      — |      — |       — |                 — |       — | Depends on prototype system, which is not implemented.                                                                                                                                                                                                                                                                                           |
| Libraries / publish / update review                  |      ↩ |      — |       ◐ |                 ↩ |       — | Figma library metadata survives round-trip. OpenPencil supports its own component-library publishing, catalogs, revision previews, linked-instance updates, Cloud workspace libraries, and community libraries, not synchronization with Figma-hosted libraries.                                                                                 |
| Prototype flows / starting points                    |      — |      — |       — |                 — |       — | Not modeled.                                                                                                                                                                                                                                                                                                                                     |
| Prototype hotspots / triggers / actions              |      — |      — |       — |                 — |       — | Not modeled.                                                                                                                                                                                                                                                                                                                                     |
| Prototype overlays / scroll-to                       |      — |      — |       — |                 — |       — | Not modeled.                                                                                                                                                                                                                                                                                                                                     |
| Motion: keyframes, timelines, presets                |     ✅ |     ✅ |      ✅ |                ✅ |       ◐ | Keyframe tracks, timelines, and Figma's motion presets open, play when presenting, edit in the Motion tab, and save so they play in Figma. Scripts reach them through the plugin API.                                                                                                                                                            |
| Smart animate / easing / spring / duration           |      — |      — |       — |                 — |       — | Easing and timing variables are kept, edited, and exported; a component behaviour's state transition plays them in preview and exported code. Prototype transitions and smart animate between frames are not modeled.                                                                                                                            |
| Interactive components                               |      — |      — |       — |                 — |       — | Figma's component-level prototype connections are not supported; OpenPencil's own behaviours make components run as Reka UI controls in preview.                                                                                                                                                                                                 |
| Dev Mode inspect / measurements / annotations        |      — |      ◐ |       ◐ |                 — |       ◐ | OpenPencil has CLI/MCP inspection and Option/Alt distance overlays, but not Figma Dev Mode annotations or its full UI.                                                                                                                                                                                                                           |
| Code Connect / dev resources / ready-for-dev         |      — |      — |       — |                 — |       — | Not modeled.                                                                                                                                                                                                                                                                                                                                     |
| Comments                                             |      — |     ✅ |      ✅ |                 — |       — | OpenPencil has its own comments pinned to layers, not Figma-compatible metadata.                                                                                                                                                                                                                                                                 |
| Version history / branches                           |      — |      — |       ◐ |                 — |       — | OpenPencil Cloud keeps its own named versions and autosaves; branches are not modeled.                                                                                                                                                                                                                                                           |
| Real-time collaboration                              |      — |     ✅ |      ✅ |                 — |       — | OpenPencil has its own P2P collaboration, not Figma-compatible metadata.                                                                                                                                                                                                                                                                         |

## Raw Kiwi metadata coverage

OpenPencil deliberately preserves many Figma/Kiwi fields even when they are not rendered or editable. These live under `SceneNode.source.fig` and are applied late during `.fig` export. A schema coverage test compares the current `fig.kiwi` `NodeChange` fields against modeled codec fields, raw-preserved fields, and intentionally schema-only metadata buckets so drift stays visible.

| Field group                                                             | Import/export |   Render |  UI | Fidelity impact                                                                                                                                                                                                                                                                                                                                         |
| ----------------------------------------------------------------------- | ------------: | -------: | --: | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `source.fig.rawSize`                                                    |            ✅ | Indirect |   — | Preserves original Figma size for round-trip. Cleared when size is edited.                                                                                                                                                                                                                                                                              |
| `source.fig.rawTransform`                                               |            ✅ | Indirect |   — | Preserves exact Figma transform. Cleared when transform is edited.                                                                                                                                                                                                                                                                                      |
| `source.fig.rawNodeFields`                                              |            ✅ |    Mixed |   — | Late-applied to exported NodeChange for round-trip fidelity; modeled edits invalidate only matching stale raw fields, while unrelated prototype/library metadata survives. Raw-field and schema coverage tests guard preservation drift.                                                                                                                                                                                                                              |
| `source.fig.layout`                                                     |            ✅ |       ✅ |   ◐ | Preserves original Figma stack metadata while using normalized layout fields.                                                                                                                                                                                                                                                                           |
| `source.fig.symbolOverrides`                                            |            ✅ | Indirect |   — | Important for instance override fidelity.                                                                                                                                                                                                                                                                                                               |
| `source.fig.componentPropAssignments`                                   |            ✅ | Indirect |   ◐ | Used for component property fidelity; not raw-editable.                                                                                                                                                                                                                                                                                                 |
| `source.fig.derivedSymbolData`                                          |            ✅ | Indirect |   — | Critical for instance-derived geometry/layout/text.                                                                                                                                                                                                                                                                                                     |
| `source.fig.derivedSymbolDataLayoutVersion`                             |            ✅ |        — |   — | Figma bookkeeping.                                                                                                                                                                                                                                                                                                                                      |
| `source.fig.uniformScaleFactor`                                         |            ✅ | Indirect |   — | Important for scaled instances.                                                                                                                                                                                                                                                                                                                         |
| Style IDs: fill/stroke/text/effect/grid                                 |             ↩ |        — |   — | Preserves style linkage for Figma, but OpenPencil has no style manager yet.                                                                                                                                                                                                                                                                             |
| Component property refs/defs/specs                                      |            ✅ | Indirect |   ◐ | Text, boolean, and instance-swap properties, their links, and exposed nested instances (`propsAreBubbled`) are authored in the panel.                                                                                                                                                                                                                   |
| State-group metadata                                                    |             ↩ |        — |   — | Preserved only.                                                                                                                                                                                                                                                                                                                                         |
| Version/sort/publish/library metadata                                   |             ↩ |        — |   ◐ | Figma metadata is preserved; OpenPencil's component-library publish/update workflow uses its own stable asset identities and revision review.                                                                                                                                                                                                                                                                                           |
| Variable and parameter consumption maps                                 |            ✅ |        ◐ |   ◐ | Filtered/preserved for safe round-trip; normalized bindings cover common cases.                                                                                                                                                                                                                                                                         |
| Page fields: background, page type, guides                              |             ↩ |        ◐ |   ◐ | Background color, background paints, page type, and guides round-trip for imported pages. Normalized page/frame guides render as overlays and support undoable editing.                                                                                                                                                                                                         |
| Text internals: `textData`, layout versions, font version, derived data |            ✅ |       ✅ |   — | Important for text fidelity; most internals are not editable. Imported derived text data, leading trim, decoration style, underline decoration paint/offset/thickness/skip-ink, semantic font metadata, and raw OpenType feature toggles are preserved for round-trip when safe; decoration style/thickness/color and leading trim now render through CanvasKit, and raster export bounds account for decoration overflow. |
| `fontVariations`                                                        |            ✅ |       ✅ |   — | Variable font axes are imported, rendered, and exported for text nodes and style runs.                                                                                                                                                                                                                                                                  |
| Raw paint/effect/vector/geometry payloads                               |            ✅ |       ✅ |   ◐ | Converted fields render; raw payloads preserve Figma import/export details, including mask, background paint, layout grid, export setting, and prototype interaction metadata where safe.                                                                                                                                                               |

## Highest-priority visual gaps

These are parsed or visible in Figma docs and most likely to cause visible differences in real design files:

1. **Masks** — tune remaining exact Figma stack semantics beyond common alpha/vector/luminance and consecutive-mask paths. `tests/fixtures/figma-oracles/masks.json` records live Figma API values for alpha, vector, and luminance masks.
2. **Corner smoothing** — expand Figma fixture comparisons and tune remaining stroke/effect edge cases.
3. **Pattern/noise/custom fills** — tune first-class pattern rendering for nested/effectful pattern sources and exact Figma hex spacing. `tests/fixtures/figma-oracles/pattern-noise-custom-paints.json` captures a real async Figma `PATTERN` payload and Figma-authored noise/texture/glass effect payloads; real `NOISE` / `CUSTOM` paint payloads remain blocked on Figma-authored samples.
4. **Variable-font and rich text fixtures** — broaden real-file coverage for variable axes, derived text data, leading trim, decoration style, underline offset/skip-ink, semantic font metadata, and raw OpenType feature metadata; `tests/fixtures/figma-oracles/rich-text-decoration.json` captures the first live Figma rich-text oracle.
5. **Boolean operation editing** — improve inspector/tooling workflows for imported boolean-operation nodes.
6. **Layout grids and guides** — broaden grid-style parity and Figma edge-case coverage; common grid geometry and page/frame guide editing are already supported.
7. **Full component property and slot workflows** — support authoring, not just preserving imported payloads.
8. **Prototype/media/interaction metadata** — schema now includes more interaction, media runtime, animation, and slide fields; start by preserving flows/connections/runtime metadata before building playback.

## Code map

| Concern                      | Files                                                                                                          |
| ---------------------------- | -------------------------------------------------------------------------------------------------------------- |
| Scene graph fields           | `packages/scene-graph/src/types.ts`                                                                            |
| Source edit tracking         | `packages/scene-graph/src/source-metadata.ts`                                                                  |
| `.fig` metadata policy       | `packages/fig/src/source-metadata.ts`                                                                           |
| Kiwi import mapping          | `packages/fig/src/node-change/convert.ts`                                                                       |
| Kiwi export mapping          | `packages/fig/src/node-change/export/node.ts`, `packages/fig/src/node-change/serialize.ts`                    |
| Kiwi schema                  | `packages/kiwi/src/fig/schema/fig.kiwi`, `packages/core/tests/io/formats/fig/import/schema-coverage.test.ts`                   |
| Renderer dispatch            | `packages/core/src/canvas/scene.ts`                                                                            |
| Fills / images / gradients   | `packages/core/src/canvas/fills.ts`                                                                            |
| Strokes                      | `packages/core/src/canvas/strokes.ts`                                                                          |
| Effects / shadows            | `packages/core/src/canvas/shadows.ts`                                                                          |
| Text rendering               | `packages/core/src/canvas/text.ts`, `packages/core/src/canvas/text-derived.ts`                                 |
| Layout engine                | `packages/core/src/layout/**`                                                   |
| Property panels              | `src/components/properties/**`, `packages/vue/src/controls/**`                                                 |
| CLI                          | `packages/cli/src/index.ts`, `packages/cli/src/commands/**`                                                    |
| MCP/tools                    | `packages/core/src/tools/**`, `packages/mcp/src/tool/registration.ts`                                          |
