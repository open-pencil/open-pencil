# MCP server setup

The desktop app starts `openpencil-mcp-http` automatically in production Tauri builds when `@open-pencil/mcp` is installed globally. By default it listens on these addresses; a port set in Settings › MCP or with `OPENPENCIL_MCP_PORT` moves them, and the server writes the addresses it uses to its discovery file:

- HTTP/RPC and the WebSocket bridge: `http://127.0.0.1:7600`
- MCP Streamable HTTP: `http://127.0.0.1:7600/mcp`

## Stdio MCP clients

Use Bun by default, naming the package: the unscoped `openpencil-mcp` on npm is not OpenPencil's.

```json
{
  "mcpServers": {
    "open-pencil": {
      "command": "bunx",
      "args": ["-p", "@open-pencil/mcp", "openpencil-mcp"]
    }
  }
}
```

If `@open-pencil/mcp` is installed globally, direct binaries also work:

```json
{
  "mcpServers": {
    "open-pencil": {
      "command": "openpencil-mcp"
    }
  }
}
```

The stdio server finds the app through the discovery file for port 7600. When the app's server uses another port, give the client the same one with `"env": { "OPENPENCIL_MCP_PORT": "7602" }` in its entry.

## HTTP / Streamable HTTP

```bash
export PORT=7600
export OPENPENCIL_MCP_ROOT=/path/to/files     # explicitly limit filesystem access

openpencil-mcp-http
# or: bunx -p @open-pencil/mcp openpencil-mcp-http
```

Authentication is enabled by default with an automatically generated token. `OPENPENCIL_MCP_AUTH_TOKEN` can supply an explicit non-empty token; an empty value disables authentication. If browser access needs CORS, set `OPENPENCIL_MCP_CORS_ORIGIN` to a trusted origin. Never combine wildcard CORS (`*`) with disabled authentication.

The CLI defaults the filesystem root to the home directory on Windows and the current working directory elsewhere. Set `OPENPENCIL_MCP_ROOT` to an explicit narrow directory rather than relying on that default.

## Browser-native WebMCP (experimental)

WebMCP is off by default. In **Settings → MCP → WebMCP**, choose **Inspect** for read-only tools or **Edit** for scoped changes. These controls are independent of local MCP settings. Supporting browsers expose inspection and undoable existing-layer/property and variable edits directly from the OpenPencil workspace through `document.modelContext`, without an MCP server connection. Discover this browser surface separately: it excludes structural creation/deletion, arbitrary JS/JSX execution, external assets, filesystem operations, and credentials.

Calls capture the active document/page. Cancellation prevents an edit from starting but does not reverse an already committed edit; use editor undo instead. Atomic edits require at most 10,000 nodes and variables combined, including when these same tools run through app AI/MCP. See the [WebMCP guide](https://openpencil.dev/programmable/mcp-server#webmcp) for scope and browser requirements.

## Tool access

Users configure local server tools in **Settings → Tool access** → **Local MCP**, independently from **Built-in AI** tool preferences. Local MCP changes require a server restart and stdio client reconnection; built-in AI changes apply to the next message. ACP and Pi agents use the MCP surface, not the direct-model AI tool selection. Tool switches are not a sandbox: enabled scripting tools can still perform operations whose dedicated tools are disabled.

Discover available tools and their arguments from the connected server or browser; availability varies by version and mode. Each tool's schema and execution/exposure metadata are authoritative. Numeric inputs accept numbers or numeric strings consistently, but reject non-finite values. Do not rely on a fixed tool count or a copied inventory.

> Tool availability can depend on server mode. `open_document` and disk-writing export paths are scoped to the effective filesystem root, and so is `save_document` when it receives `path`; without one it saves to the file the document is open from. For the desktop app's server, set the root in Settings › MCP: the app replaces an `OPENPENCIL_MCP_ROOT` value set before launch. For a server you start yourself, set `OPENPENCIL_MCP_ROOT` explicitly.
