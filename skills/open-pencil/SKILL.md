---
name: open-pencil
description: Work with Figma .fig design files and the running OpenPencil editor — inspect structure, query nodes, analyze design tokens, export PNG/SVG/PDF/JSX, and modify designs programmatically. Use when asked to open, inspect, export, analyze, or edit .fig files, or to control the running OpenPencil app.
---

# OpenPencil

OpenPencil provides a CLI and MCP server for `.fig` design files and the running OpenPencil editor.

Use two modes:

- **App mode** — connect to the running OpenPencil editor by omitting the file argument.
- **Headless mode** — work with `.fig` files directly by passing a file path.

```bash
# App mode — operates on the document open in the editor
openpencil tree

# Headless mode — operates on a .fig file
openpencil tree design.fig
```

Use `openpencil --help`, per-command help, and the connected MCP server’s tool schemas to check the installed version’s capabilities. See the [CLI reference](https://openpencil.dev/reference/cli) and [MCP guide](https://openpencil.dev/programmable/mcp-server) for current documentation.

Install with `bun add -g @open-pencil/cli` for the CLI and `bun add -g @open-pencil/mcp` for the MCP server, which the desktop app also starts for external clients.

## References

Read the one the task needs; each is complete on its own.

- [CLI](references/cli.md) — commands with examples: inspect, find and XPath query, export and convert, analyze and lint, diff, documents, settings, and `tool` for calling any MCP tool from the shell.
- [Scripting](references/scripting.md) — `eval` scripts: Figma's rules for fonts, text ranges, and paints, and the `openpencil` API for variables and formulas, control behaviours, comments, and statuses.
- [Design authoring](references/design-authoring.md) — read before creating or modifying designs with JSX. It is generated from the renderer's own guidance, tested examples, and metadata; over MCP, `get_authoring_reference` returns the connected version's copy.
- [MCP setup](references/mcp-setup.md) — client configuration, HTTP server, authentication, the filesystem root, WebMCP, and tool access settings.

## MCP workflow

Tool schemas from the connected server are authoritative: availability varies by version, mode, and the user's tool access settings, so discover tools there rather than from a copied list.

1. **Find or open a document** — `list_documents` for open tabs and their IDs; `open_document { path }` within the effective filesystem root (`list_recent_documents` lists recently opened files there), or `create_document {}` (`kind: "board"` or `"slides"`, or a `.jam` or `.deck` path, for a board or a deck). Pass `document_id` and `page_id` explicitly. A call that names none works on the document your MCP session last named, opened, created, or activated (at first, the active tab), so a tab the user brings to the front does not redirect it; `activate_document { document_id }` brings a tab to the front when the user should see it.
2. **Query** — `get_page_tree`, `find_nodes`, `query_nodes`, `get_node`, `list_pages`, `get_current_page`. Use `list_page_tree` for page folders (not layers). Group existing pages with `create_page_folder { name, page_ids }`, then reorder a page or whole folder with `move_page_item { item_id, parent_id, index }` (null parent for root, final zero-based sibling index).
3. **Inspect** — `get_jsx`, `diff_nodes`, `diff_pixels`, `describe`, `export_image`, `export_svg`, `export_pdf`.
4. **Modify** — `render`, `batch_update`, `update_node`, `set_fill`, `set_layout`, `create_shape`, `import_svg`, etc. To fill a layer with a photo, pass `set_image_fill` the file as `image_path` inside the MCP root rather than its Base64 as `image_data`, which a client can cut short. For a flowchart, write it as Mermaid and call `import_mermaid { mermaid }`: it lays out FigJam shapes, sections, and connectors without overlaps and returns each node's layer id, instead of placing shapes and connectors by hand. To start from or compare against a live site, call `import_web_page { url, width? }`: the running app reads the page, runs its scripts on desktop, and places it as layers in one frame that keeps its address; headless runs cannot. When layers you created overlap, call `arrange { ids }`: it spreads them apart and keeps each near where it was. `arrange` also packs screens (`mode: "pack"`) and lays shapes out along the connectors joining them (`mode: "flow"` for flows, `"tree"` for hierarchies, `"radial"` for mind maps, `"network"` for relationship maps).
5. **Save/export** — `save_document`, `export_image`, `export_svg`, `export_pdf`, `export_code`, or CLI `export`.
6. **Close** — `close_document { document_id, unsaved }` closes a document tab after the workflow. With unsaved changes it fails unless `unsaved` is `"save"` or `"discard"`; automation never prompts in the app.

Use `undo` / `redo { document_id }` to step back your own changes. They refuse when the newest step was made by the user in the editor; never work around that. `get_settings` and `update_settings { settings }` read and change editor preferences such as theme, language, and snapping; they never expose credentials, models, or tool access.

## Working rules

- Start with `info` or `get_page_tree`, then narrow with `tree --depth 2` or `query_nodes` (XPath) rather than reading a whole large document.
- Build layers with `render` from JSX strings, and read any node back with `get_jsx` in the same format. Long JSX comes back outlined: deep layers are written with `keepChildren` and a comment naming their ID to read next, and rendering the outline with `replace_id` on that node keeps those layers' children.
- Check your work by looking at it: `export_image` of the affected nodes (`--node` in the CLI), and `diff_pixels` to confirm an edit changed only the intended region. `diff_nodes` compares two nodes as a patch of JSX attributes; `preview_patch` previews one and `apply_patch` applies it only if the nodes still match.
- `export_svg` lists the effects SVG cannot draw, such as glass, in `warnings`; the SVG leaves them out.
- `lint` lists findings with their `fix` and `suggestions`; `lint_fix` applies the safe fixes, and the first suggestion of each finding with `suggestions: true`.
- The running editor shows each MCP session as an agent at the layers its tools touch, and follows it when the user has Follow agents on. When you were given a name to work under, pass it as `agent_name` with every call: calls with one name show as one agent under that name, so agents sharing a session stay apart. Leave the user's selection and view alone (`zoom_to_fit`, `set_viewport`) unless they ask to be shown something.
- Before turning a design into frontend code, call `get_codegen_prompt` for the connected version's guidelines. `export_code` generates layers as Vue or React components or HTML, as the Code panel does; start from its files rather than writing components from `get_jsx`.
- Write design documentation as a spec with `create_spec`: Markdown on the canvas, one layer per block, with `::instance{component="Button" variant="Primary"}` blocks that render real instances. Read it with `get_spec`, then change part of it with `edit_spec`'s `old_string`/`new_string`.
- A deck (`.deck`) is slides in sections. Over MCP, `get_deck` outlines it, `create_slides` and `move_slides` build its order, `set_slides` sets notes, skipping, and transitions, and `set_animations` makes layers steps of a slide's build; a slide's ID is the parent for what you draw on it. A duration or easing takes a value or a variable by name, as `{ "duration": { "variable": "Motion/Slow" } }`.
- Use `openpencil tool call` for MCP tools without a dedicated CLI command, `eval` for Figma Plugin API operations no tool covers, and `--json` when piping CLI output to scripts.
- In app mode, `eval` and MCP changes show live in the editor.
