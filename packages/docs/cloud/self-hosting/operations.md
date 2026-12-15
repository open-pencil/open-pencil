---
title: Operating Cloud
description: Run operator commands, track errors, back up, upgrade, and harden a self-hosted OpenPencil Cloud server.
---

# Operations

## Operator commands

The server's own command runs them, with the same `OPENPENCIL_CLOUD_CONFIG` and secrets as the server, except `admin`, which needs only `DATABASE_URL`. From the npm package, run `openpencil-cloud <command>`; from the image, a one-off container runs `node server.mjs <command>`, such as `docker compose -f compose.self-hosted.yml run --rm openpencil node server.mjs migrate` beside the example Compose file. `openpencil-cloud <command> --help` lists each one's arguments.

| Command           | Purpose                                                          |
| ----------------- | ---------------------------------------------------------------- |
| `serve`           | Run the server, which the command does when given no other       |
| `migrate`         | Apply database migrations                                        |
| `cleanup`         | Run one cleanup pass outside the server worker                   |
| `quota:reconcile` | Recompute stored usage from committed revisions                  |
| `entitlements`    | Inspect or set an account's entitlements (`get`, `set`, `clear`) |
| `admin`           | Approve people and grant deployment administrators               |

From a repository checkout, once `bun run build:packages` has built the workspace, `bun --filter @open-pencil/cloud <command>` runs each command but `serve` from source; the server itself runs with `bun --filter @open-pencil/cloud dev`, or `start` after `build:standalone`.

## Error tracking

The server reports nothing unless you ask it to. Add an `[error_tracking]` table with `provider = "posthog"` to send errors no request handled, and failures of startup once the configuration parses, background work, cleanup, email delivery, and the collaboration relay, to PostHog error tracking. `host` defaults to PostHog's EU Cloud, `https://eu.i.posthog.com`; set `https://us.i.posthog.com` or your own instance's address instead. The project API key defaults to `POSTHOG_PROJECT_API_KEY`. Each report carries the error's message and stack, the runtime, the deployment mode and host, where the error was caught, and for a request its method, route pattern, and request ID. By default it names no account and no record, and it never creates a person in PostHog, and it leaves out the client's address and the request body, though an error's message can quote a value the failing code handled, such as a malformed ID in a database error. Set `include_ids = true` to also send the signed-in user's account ID, as the report's `distinct_id`, and the IDs of the documents, workspaces, comment threads, comments, versions, revisions, shares, and uploads involved, as `document_id` and the like. That makes an error traceable to whoever met it, and makes those IDs personal data you send PostHog, so say so in your privacy notice. Invitation links' IDs are never sent, since the link is the ID. Still no person profile is created. Errors are logged either way, one JSON line each with its `level`, `message`, `source`, method, route, `requestId`, and the same account and record IDs, whatever `include_ids` says. On Cloudflare Workers that is the request's ray ID, its `cf-ray`; on Node and Bun, the `X-Request-Id` a proxy in front set, such as nginx's `$request_id`, else a new UUID. Behind Cloudflare, a Node server still uses `X-Request-Id`, so have the proxy set it to the ray ID if you want both to match. The server answers every HTTP request with that ID as `X-Request-Id`.

## Backups and upgrades

Back up PostgreSQL and the bucket together. To upgrade, build the new version, stop the old process, and start the new one: it applies migrations before it accepts requests. Migrations only move forward, so restore the database backup to roll back.

Cloud's migrations started over before the first stable release. A database created by an earlier build, a pre-release or one built from source, cannot be upgraded to a build that has the new migrations: recreate it and the bucket's documents. Recreate the services server's database too, or drop its tables when it shares Cloud's, since its migrations started over as well.

## Hardening

Replace every development credential, including the ones in the example Compose files. The [security checklist](https://github.com/open-pencil/open-pencil/blob/master/packages/cloud/deploy/security.md) covers the remaining checks.
