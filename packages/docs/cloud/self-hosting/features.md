---
title: Access and Features
description: Choose who can use a self-hosted OpenPencil Cloud server and how, and turn on embedding, connected apps, and a community gallery.
---

# Access and Features

Once the server [runs](./), these settings decide who reaches its editor and links, which editors may connect, what people accept, and what else it offers. Each one lives in the server's TOML file.

## The Editor Address

The server serves the editor at its own address. Visitors who are not signed in get a welcome page there first, where they sign in or use the editor without an account. Signed-in people whose account may use the server get the editor, already connected to it; an account waiting for approval gets a page that says so. Invitation and share links open the editor too.

For a server only its members use, set `deployment.local_editor = false`: the welcome page then offers only signing in, and every editor page asks for it. To keep shared links to members too, turn off `guest_view`, `guest_edit`, and `guest_presence` under `[entitlements.sharing]`; links then open after signing in to the server. With `guest_view` on and `guest_edit` off, as the shipped configurations have it, a guest opens an edit link view-only and signs in to edit.

Set `deployment.agent_pairing = true` to let the server's editor pair with a coding agent without an account, from the agent's own sign-in where `[oauth]` is on and `deployment.local_editor` is left on, or through **Settings → MCP → Agent in this browser** ([how it works](../../developers/mcp-server#agent-pairing)). The server then also answers the MCP endpoint at `/mcp` for pairing tokens, which reach only the designs open in the browser holding them; it keeps no design, deletes a pairing token once its agent collects it or the minute to do so has passed, and, with `[authentication.trusted_proxies] headers` set, limits each address's calls. It is off unless you set it.

Links the server sends point at its own address: `/documents/<id>` for a document, `/share/<id>` for a shared link, and `/invitations/<id>` for an invitation. An editor at another address, such as a development build, can still connect when its origin is in `deployment.trusted_origins`; people sign in there by approving a code, as in the desktop app.

## Your Own Identity Provider

People can sign in through an OpenID Connect provider you run or rent, such as Keycloak, Authentik, or Okta. Register OpenPencil there as a confidential web client with the redirect URI `<public_url>/api/auth/callback/oidc`, then add the provider, with its client secret in `OIDC_CLIENT_SECRET`:

```toml
[authentication.providers.oidc]
issuer = "https://id.example.com"
name = "Acme"
client_id = "openpencil"
```

`issuer` is the address the provider's `/.well-known/openid-configuration` is under. The sign-in button says `name`, as in **Continue with Acme**, or **SSO** without one. The issuer must use HTTPS, except on `127.0.0.1` or `[::1]` for development.

The server sends the client secret by HTTP Basic, the OpenID Connect default. If the provider registered the client to take it in the request body, add `token_endpoint_auth_method = "client_secret_post"`.

The provider must send each person's `email`, with `email_verified` set to `true`. The server makes no account under an address the provider has not verified, and links none to an existing account, since anyone could claim it. `[authentication.enrollment]` still decides who may use the server: with `mode = "approval"` an administrator reviews people who come through the provider too. Taking someone out of the provider stops new sign-ins through it, but does not end the sessions they have; suspend them in the console for that.

Editors from before this provider was supported connect to the server but show no button for it.

## Embedding in Other Sites

Other sites can show documents shared by link, and community gallery documents, in a frame at `/embed/…`, read-only and without the visitor's account. A shared document keeps up with edits as they happen; a community document shows its latest version, or the one its address names. Self-hosted servers keep this off; turn it on under `[deployment.embedding]`, and list the sites that may embed documents, or leave the list out to let any site:

```toml
[deployment.embedding]
enabled = true
allowed_origins = ["https://wiki.example.com"]
```

Only `/embed/…` pages may be framed; every other page of the server refuses to be. A shared link embeds only where guests may view it (`guest_view` under `[entitlements.sharing]`), since an embed never signs in. Embeds are never indexed, whatever `deployment.indexing` says.

## Your Name on the Server's Pages

The server's public pages, such as its community gallery, carry your name rather than OpenPencil's: the bar shows the server's address, the gallery, and help, and the footer your legal links with a small "Powered by OpenPencil". Name the server, add your logo, and point help at your own page under `[deployment.branding]`:

```toml
[deployment.branding]
name = "Acme Design"
logo_url = "https://acme.example/logo.svg"
help_url = "https://intranet.acme.example/design-help"
```

Without `help_url`, help goes to the OpenPencil documentation. The addresses must be `http` or `https`.

## Editor Versions

When a server update needs a newer editor, set `deployment.minimum_editor_version`, such as `"0.17.0"`. An older desktop app then shows a banner offering its update instead of connecting, and the server answers its requests with `426 Upgrade Required`; a browser tab on an older editor offers a reload. Requests that name no editor version, from the CLI or MCP, are served as before.

Turning on GitHub sign-in (`[authentication.providers.github]`) needs a minimum too. Editors from before GitHub sign-in cannot read the server once it offers GitHub: the oldest fail to connect, and the rest fail to open the account pages of anyone who signed in with GitHub. Set `minimum_editor_version` to an editor release that offers GitHub sign-in in the same change.

Versions compare in SemVer order, where a pre-release comes before its release: `"0.18.0"` turns away `0.18.0-beta.2`. To let a release's betas and nightlies in, name the earliest one you accept, such as `"0.18.0-beta.1"`; nightlies come after their release's betas, so `"0.18.0-nightly.20261116"` admits nightlies from that day on but no betas. Editors before 0.18.0 cannot read a pre-release minimum and stop connecting, so name one only when the minimum is already 0.18.0 or later.

## Terms and Privacy

The server shows no terms or privacy policy of its own: you run it, so the documents are yours to write. Add a `[legal]` table to link them. `terms_url` and `privacy_url` appear under the sign-in buttons and in the footer of the server's pages, `abuse_email` as a Report abuse link there and as the address a document's owner writes to when an administrator blocks it, and `minimum_age` as a line at sign-up; editors read them from discovery too. With `require_acceptance = true`, which needs both `terms_url` and `terms_version`, each account accepts that version on its first sign-in, and again whenever you change it, before it can use the server; declining signs out. Until it accepts, the account can still download its documents and delete itself from the terms page, and nothing else. The server records which version each account accepted and when, so give each version that needs accepting again a value never used before: going back to an earlier one asks nobody who accepted it.

## Connected Apps

Add an `[oauth]` table to let people connect apps to their accounts through OAuth, with the server as the [apps' authorization server](../apps#for-app-developers):

```toml
[oauth]
enabled = true
```

Apps register themselves, so anyone can register one, but each connection takes the person's approval and reaches one workspace they pick. Connected apps then read, and with the person's approval change, that workspace's documents, so say so in your privacy notice. Without the table, the server accepts no apps and its account pages have no **Connected apps**.

The table also opens the MCP endpoint at `/mcp`, which apps such as ChatGPT, Claude, and Grok connect to, and lets apps name a client ID metadata document instead of registering: the server then fetches that document from the app's address, refusing private, loopback, and link-local addresses and redirects.

To list your server's app in ChatGPT's app directory, OpenAI checks that you control its domain with a token from its platform. Put the token in the table, beside `enabled = true`, as `openai_apps_challenge = "<token>"`, and the server answers it as plain text at `/.well-known/openai-apps-challenge`.

## Webhooks

Workspace admins can add [webhooks](../webhooks) that tell other services what happens in a workspace. They're on unless `[entitlements.webhooks] enabled = false` turns them off, or a plan from the database does for an account's workspaces.

Requests go only to public HTTPS addresses: the server refuses an address that resolves to a private, loopback, or link-local network, and follows no redirects. For a server whose members you trust with your network, such as one inside a company, let webhooks reach it too:

```toml
[webhooks]
allow_private_addresses = true
```

This also takes plain `http:` addresses. Deliveries go through an outbox in PostgreSQL, like email, with each request's body encrypted until it's sent; tune it under `[workers.webhooks]`. On Cloudflare, a request sends what it queued once it finishes, and the Cron Trigger sends the rest, so a retry or a `document.changed` event waits for the next run.

## Community Gallery

Add a `[community]` table with a workspace's ID to make that workspace a public gallery:

```toml
[community]
workspace = "0f6b1c1e-6a8e-4b8e-9a4f-3c2d1e0f9a8b"
```

Anyone can then open its documents read-only, without signing in or a share link, and **everything saved there is public**: saving a document to the workspace publishes it, and moving it out or to Trash takes it down. Its members work in it as in any workspace. A document the members couldn't open either, because it is in Trash, an administrator blocked it, it was never saved, or its creator is banned, stays out of the gallery.

The server shows the gallery at `/community`, and each document's page at `/community/<document>`: its preview, its named versions, and buttons that open it read-only in the browser, at `/community/<document>/open`, or in the desktop app. Both pages carry the title, description, and preview image that link previews read.

Its data is served without signing in:

- `GET /api/community` lists its documents, most recently changed first, each with its named versions and the path of its thumbnail.
- `GET /api/community/<document>/document` downloads a document as it is now, or with `?version=<version>` as one of its named versions; other history stays private.
- `GET /api/community/thumbnails/<document>/<revision>` is the thumbnail the document's saved file carries. The address changes with each save. It is cached for five minutes, like the list, so a document taken down or moved out of the gallery stops showing soon after.
- `GET /api/community/libraries` lists the libraries its documents publish, each at its newest revision, and `GET /api/community/libraries/<library>` downloads one, with `?revisionId=<revision>` an earlier revision. Any workspace can use them read-only. A library leaves the gallery with its document.

Name a version for each state you want people to be able to open later, such as a release.

Add `tour = "<document ID>"` to the table to name the gallery document editors open as their tour: Help → Open the Tour, the welcome dialog's tour, and `/demo` open it from the official server; an editor built to name your server as its official one opens yours. Any page may read the gallery and the server's discovery, so these addresses answer every origin, without cookies.

These routes are limited per visitor by IP address, which the server only knows from a header your proxy sets. The proxy must overwrite that header or append the client's address to it; one it passes through unchanged is whatever the client sent. Name that header under `[authentication.trusted_proxies]` before you turn the gallery on, and let only the proxy reach the server: a request without the header has no IP to count, so nothing limits it.
