# @open-pencil/cli

Headless command line for [OpenPencil](https://openpencil.dev) and `.fig` files: inspect documents and layers, query with XPath, export to PNG, JPG, WEBP, SVG, PDF, PPTX, JSX, HTML, or `.fig`, import HTML/CSS/Tailwind, lint design files, analyze and extract design tokens, and script documents through `eval` with a Figma Plugin API-compatible `figma` global and an `openpencil` global for what OpenPencil adds, such as component behaviours and slots.

```sh
npm install -g @open-pencil/cli   # or: bun add -g @open-pencil/cli
openpencil --help
openpencil eval design.fig -c "return figma.currentPage.children.length"
```

Inspection commands support `--json` for automation. The MCP server ships separately as `@open-pencil/mcp`.

On macOS, Windows, and Linux on x64 (glibc or musl), npm also installs the CLI compiled into one program for your system, which starts several times faster; `openpencil` runs it under Node or Bun alike. Elsewhere, or with `OPENPENCIL_CLI=js`, it runs as JavaScript; `OPENPENCIL_CLI=compiled` fails instead where no compiled program starts. On x64 the program needs a CPU with AVX; on Linux and macOS a CPU without it runs the JavaScript, and on Windows set `OPENPENCIL_CLI=js`. Each program's package carries the licenses of the Bun runtime, packages, and fonts it holds in `dist/THIRD-PARTY-NOTICES.md`.

- CLI reference: https://openpencil.dev/programmable/cli/inspecting
- Scripting with the Plugin API: https://openpencil.dev/programmable/cli/scripting
- Source and issues: https://github.com/open-pencil/open-pencil

MIT License.
