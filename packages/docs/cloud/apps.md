---
pageClass: guide
title: Connected Apps
description: Let apps such as ChatGPT, Claude, and Grok reach one OpenPencil Cloud workspace through OAuth and MCP, see what each app may do, and disconnect it.
---

# Connected Apps

A Cloud server can let apps work with your documents for you, without you handing them a password or a token. A server accepts apps when its operator [turns them on](./self-hosting/features#connected-apps); its account pages then show **Connected apps**.

## Use Cloud in ChatGPT, Claude, and Grok

Apps that work with remote MCP servers can manage your Cloud documents and work on their designs.

1. In the app, add a custom connector with your server's address followed by `/mcp`, such as `https://cloud.example.com/mcp`.
2. Keep OAuth as its sign-in, and connect.
3. On the server's **Connect an app** page, check the app and pick a workspace, then click **Allow**.

The app then has three kinds of tools:

- **Documents**: list the workspace's documents, create one, move one to Trash and back, and list or save versions. These work whether or not the document is open anywhere.
- **Design**: the tools OpenPencil's own [MCP server](../developers/mcp-server) has, such as reading the page tree, building layers from JSX, and changing them. They run in OpenPencil, in an editor where you have the document open and are signed in as you, so open the document first. When it isn't open, the app gets its link to give you.
- **Guides**: `get_authoring_reference`, the JSX that `render` accepts, and `get_codegen_prompt`, guidelines for turning a design into code. The server answers them itself, so they work with no document open and no skill installed.

In apps that show widgets, such as ChatGPT and Claude, a reply that creates a document, or changes one with a design tool, shows it live and read-only under the answer, with **Open in OpenPencil**, **Copy link**, and, where the app allows it, **Full screen**. Moving a document to Trash or back shows none. The widget sees that document alone, for a few minutes at a time, and stops when you disconnect the app.

You see the app at work on the canvas. Everyone in the document sees its edits as yours, and you undo them as your own. An app that may only read gets the reading tools alone.

### Coding agents

Command-line agents connect the same way, from the terminal:

- **Claude Code**: `claude mcp add --transport http openpencil https://cloud.example.com/mcp`, then sign in from `/mcp`.
- **Codex**: `codex mcp add openpencil --url https://cloud.example.com/mcp`, which signs in at once. Codex asks before each tool that changes a document, and `codex exec`, which cannot ask, refuses them. To let one `codex exec` run change documents, pass `-c 'mcp_servers.openpencil.default_tools_approval_mode="approve"'`. Set in `~/.codex/config.toml` instead, it stops the prompts in every session, interactive ones too, until the line is removed.

On the sign-in page, **Use without an account** [pairs the agent with your browser](../developers/mcp-server#agent-pairing) instead.

## Connect an App

When an app asks to connect, it sends you to the server's **Connect an app** page. Sign in if you aren't, then check:

- **The app**: its name and the address it registered with. The server doesn't vouch for either, so connect only apps you trust.
- **What it may do**: read your documents, or read and change them. Apps that ask to stay connected keep working until you disconnect them; others stop after an hour.
- **Which workspace**: an app reaches the one workspace you pick. To use it with another, connect it again and pick that one.

**Allow** sends you back to the app; **Deny** tells it you refused. The page asks you each time an app connects, so an app never gets a workspace you didn't pick.

An app reaches the workspace's documents, with their versions, images, and comments. It can't make workspaces, share documents or invite people, see who else is in the workspace, reach documents shared with you from elsewhere, or change anything about your account.

## Disconnect an App

1. Open your [account pages](./account) and click **Connected apps**. Each app is listed with the workspace it reaches, what it may do, and when you connected it.
2. Click **Disconnect** beside the app. It stops at once.

An app also stops when you leave the workspace it reaches, or when your account is deleted. Signing out of the browser you connected an app from doesn't disconnect it.

## For App Developers

The server is an OAuth 2.1 authorization server, and its document API at `/api` the protected resource:

- `/.well-known/oauth-protected-resource/api` names the resource and its authorization server (RFC 9728); a request without a valid token gets `401` with a `WWW-Authenticate` header pointing there.
- `/.well-known/oauth-authorization-server/api/auth` has the authorization server's metadata (RFC 8414), including its registration endpoint. Apps register themselves (RFC 7591) and use the authorization code flow with PKCE (`S256`).
- Scopes are `documents:read`, `documents:write` (which includes reading), and `offline_access` for a refresh token. Send the API's address as `resource` (RFC 8707).
- Access tokens start with `opa_`, last an hour, and are sent as `Authorization: Bearer <token>`. A route the token's scopes don't cover answers `403` with `insufficient_scope`; anything outside the granted workspace answers `404`.
- Instead of registering, an app may use the address of a client ID metadata document it serves as its `client_id` (`client_id_metadata_document_supported`), as MCP clients do. The server fetches it only from public addresses and never follows redirects. A fetched document stands for five minutes, and fetches are limited per site; while a site is over its limit, an app fetched in the last day keeps connecting.
- The MCP endpoint at `/mcp` (Streamable HTTP, stateless) is a protected resource too, described at `/.well-known/oauth-protected-resource/mcp`. A token for either resource reaches both, and each MCP tool is a request to the document API with the caller's token, so it reaches exactly what the token does. Only the guides, fixed text, make no document API request, though they too take an access or pairing token. Personal access tokens work there as well.
- For an app connected through OAuth, `create_document` and the design tools that change a document name a widget, `ui://openpencil/document/<version>` (MCP Apps, `text/html;profile=mcp-app`), which frames the server's embed of that document. The widget calls `view_document`, a tool only widgets see, for the embed's address: `/embed/view/<id>#<ticket>`, where the `opv_` ticket reads that one document and joins its room to view, lasts fifteen minutes, and stops when the app is disconnected, disabled, or loses `documents:read`; a view already following the room keeps its room ticket until that expires, within five minutes. Personal access tokens and paired agents get no widget.
- Design tools also run through the document API: `POST /api/documents/<id>/tools/read` and `/tools/write` take `{ "name": "<tool>", "args": { … } }`, and answer `409` with `editor_not_open` when nobody who may run the call has the document open. A tool for one kind of document, such as the slide tools for decks, answers `422` with `wrong_document_kind` on another; `/mcp` lists every tool, since a stateless server cannot tell a client its list changed.
