---
title: Self-hosting OpenPencil Cloud
description: Run your own OpenPencil Cloud server with PostgreSQL and an S3-compatible bucket, as a Node process or on Cloudflare Workers.
---

# Self-hosting OpenPencil Cloud

OpenPencil Cloud is one Node.js 22.12+ process in front of PostgreSQL 15 or later and an S3-compatible object store, with optional SMTP for email. The same process serves the API, the collaboration relay, the editor, and the server's own pages for signing in, account security, and administration. It also runs on [Cloudflare Workers](./cloudflare) with the same configuration. People connect to it from the editor as described in [OpenPencil Cloud](/cloud/).

## Install

Each release publishes an image, `ghcr.io/open-pencil/cloud`, with the server and the editor and pages it serves, for `linux/amd64` and `linux/arm64`. It is tagged with the version (`0.17.0`), the minor version (`0.17`), and `latest`; prereleases are tagged with their version and `next`. Give it the [configuration](#configure) through a mounted TOML file and the environment:

```sh
docker run -p 8787:8787 \
  -v ./openpencil-cloud.toml:/etc/openpencil/openpencil-cloud.toml:ro \
  -e OPENPENCIL_CLOUD_CONFIG=/etc/openpencil/openpencil-cloud.toml \
  --env-file .env \
  ghcr.io/open-pencil/cloud:0.17
```

The image serves its own editor and pages from `/app/site`, so leave `OPENPENCIL_CLOUD_SITE_DIR` out of the `.env` it is given, or the variable points the server somewhere the container does not have. It listens on port 8787, and reports health from `GET /ready`. `docker run … ghcr.io/open-pencil/cloud node services.mjs` runs the [services server](./ai-services) instead.

To try it on one machine, [`compose.self-hosted.yml`](https://github.com/open-pencil/open-pencil/blob/master/packages/cloud/deploy/compose.self-hosted.yml) runs the image with PostgreSQL, SeaweedFS for storage, and Mailpit for email, configured by [`self-hosted/openpencil-cloud.toml`](https://github.com/open-pencil/open-pencil/blob/master/packages/cloud/deploy/self-hosted/openpencil-cloud.toml):

```sh
cd packages/cloud/deploy
BETTER_AUTH_SECRET=$(openssl rand -hex 32) docker compose -f compose.self-hosted.yml up
```

Open `http://localhost:8787` and sign up; the confirmation email is at `http://localhost:8025`. Its storage keys and passwords are fixed development values, and it answers only on this machine, so set up your own database, storage, and email for a server other people use.

The server alone is also published to npm as `@open-pencil/cloud` and runs on Node.js 22.12 or later. It does not include the editor and pages, `dist-cloud/`, which are built from a checkout as below; without them the server runs its API alone.

```sh
npm install -g @open-pencil/cloud
openpencil-cloud --help
```

## Build from Source

From a checkout of the repository:

```sh
bun install
bun run build:packages
bunx playwright install --with-deps chromium     # draws the demo document's shader fills
bun run build:cloud                              # writes dist-cloud/: the editor and the server's pages
bun --filter @open-pencil/cloud build:standalone # writes packages/cloud/dist-standalone/
```

`dist-standalone/` bundles the server's dependencies, so copy the whole directory, together with `dist-cloud/`, to a host that has Node but no `node_modules`. Start the server with `node dist-standalone/server.mjs`, or with `openpencil-cloud` when it is installed from npm.

## Configure

Settings live in a TOML file; environment variables supply secrets and tell the server where that file and the site build are and where to listen.

1. Copy [`openpencil-cloud.example.toml`](https://github.com/open-pencil/open-pencil/blob/master/packages/cloud/deploy/openpencil-cloud.example.toml) and set at least:
   - `deployment.public_url`: the address the server answers on, for example `https://cloud.example.com`;
   - `[object_storage]`: the bucket's endpoint, region, and name.
2. Copy [`.env.example`](https://github.com/open-pencil/open-pencil/blob/master/packages/cloud/deploy/.env.example) and set:
   - `OPENPENCIL_CLOUD_CONFIG`: the path to the TOML file;
   - `OPENPENCIL_CLOUD_SITE_DIR`: the path to `dist-cloud/`. Without it the server still runs its API, but the editor and the sign-in, account, and administration pages answer 404, and it warns at startup;
   - the secrets the TOML names, by default `DATABASE_URL`, `BETTER_AUTH_SECRET`, `S3_ACCESS_KEY_ID`, and `S3_SECRET_ACCESS_KEY`, plus `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `APPLE_PRIVATE_KEY`, `GITHUB_CLIENT_SECRET`, `OIDC_CLIENT_SECRET`, `S3_SESSION_TOKEN`, `OPENPENCIL_CLOUD_SMTP_USER`, and `OPENPENCIL_CLOUD_SMTP_PASSWORD` when their sections are enabled.
3. Start the server with the environment loaded, for example `node --env-file=.env dist-standalone/server.mjs`, or, installed from npm, `node --env-file=.env "$(command -v openpencil-cloud)"`.

Use `{ from_env = "CUSTOM_NAME" }` in the TOML to read a secret from a different variable. A missing required secret stops startup and names the variable without printing a value.

The server migrates the database before it accepts requests and listens on `PORT` (default `8787`) and `HOST` (default `0.0.0.0`). `GET /ready` reports readiness.

[Access and Features](./features) covers the settings that decide who uses the server and how: guests, embedding, your name on its pages, editor versions, terms, connected apps, and a community gallery.

## Reverse Proxy

- Terminate TLS in front of the server and the object store, on stable hostnames.
- Forward WebSocket upgrades for `/api/collaboration/relay`, and for `/api/agent-pairing/relay` where `deployment.agent_pairing` is on. Collaboration tickets name the relay at `public_url` with a `ws:` or `wss:` scheme; set `[collaboration] relay_url` when clients reach it elsewhere.
- The object store must accept presigned uploads from the editor's origins: allow `PUT` and `GET` from `public_url` and any `trusted_origins` in its CORS rules, with the `Range` request header, which Home uses to read a document's preview without downloading the whole file.

## The First Administrator

Set `[authentication.enrollment] mode = "approval"` for a controlled deployment: a verified identity then creates a pending request that an administrator reviews. Startup never grants roles, so bootstrap the first operator with the server's `admin` command, wherever it can reach the server's database. The command needs only `DATABASE_URL`, and refuses a database the server's version has not migrated yet:

```sh
DATABASE_URL=postgres://… openpencil-cloud admin approve owner@example.com
# after that person signs in once
DATABASE_URL=postgres://… openpencil-cloud admin grant owner@example.com
```

With the image, run it in a one-off container instead, such as `docker run --rm -e DATABASE_URL ghcr.io/open-pencil/cloud node server.mjs admin approve owner@example.com`, or `docker compose -f compose.self-hosted.yml run --rm openpencil node server.mjs admin …` beside the example Compose file. [Operator commands](./operations#operator-commands) lists the rest.

From then on, deployment administrators approve requests and grant or revoke the role in the server's administration pages, which ask for two-step sign-in first; keep the command for when no administrator can sign in. Deployment administrators are separate from workspace administrators.

Deployment administrators can see what every document on the server looks like: **Documents** and **Reports** in the console show the thumbnail each document was last saved with, along with its kind, owner, when it last changed, and who beyond its workspace can open it, through the community gallery or a share link. They can also download any saved document, to open it in the app without changing the original; **Activity** records each download. Say so in your privacy policy.

