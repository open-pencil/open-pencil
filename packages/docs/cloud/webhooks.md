---
pageClass: guide
title: Webhooks
description: Tell another service when something happens in an OpenPencil Cloud workspace, such as a design marked Ready for dev or a new comment, with signed HTTP requests.
---

# Webhooks

A webhook sends an HTTP request to an address you choose when something happens in a workspace: a document is created or changed, a layer is marked **Ready for dev**, someone comments, or someone joins. Use one to post in a chat, open a ticket, or start a build that exports the design.

Webhooks belong to a workspace, and its admins manage them. A server offers them where its plan or its operator allows.

## Add a Webhook

1. Open the workspace's **Members** dialog from its header on Home, and choose **Webhooks**.
2. Click **Add webhook**, enter the address that receives the requests, and choose the events it hears about.
3. Click **Add**, and copy the **signing secret** it shows. It's shown once: keep it with the service that receives the requests.

**Send test** sends a `webhook.ping` event right away. **Recent deliveries** lists what was sent, with the answer each got, and **Resend** sends one again.

The address must be HTTPS and reachable from the internet. A server your team runs can also allow addresses on its own network, and then takes plain HTTP too, which isn't encrypted, while one hosted on Cloudflare needs a host name rather than an IP address.

## Events

| Event | When |
| --- | --- |
| `document.created`, `document.renamed`, `document.trashed`, `document.restored`, `document.deleted` | A document is created, renamed, moved to Trash or back, or deleted forever from Trash. |
| `document.changed` | A document's content changed, by a save or by restoring a version. Saves in the five minutes after the first one count as one change, so the event names the latest revision. It arrives about five minutes after the first save. |
| `version.created` | Someone saved a named version. |
| `status.changed` | A save, or restoring a version, changed the [status](/user-guide/statuses) of one or more layers, such as **Ready for dev**. The editor that saves reports the statuses, except from older versions of OpenPencil, with more than 1,000 layers that have one, or while a page hasn't loaded. A change isn't told when the save before or after it left them out; a save of a document where no layer has a status still counts as reporting them. |
| `comment.created`, `comment.resolved`, `comment.reopened` | Someone commented or replied, or resolved or reopened a thread. |
| `member.added`, `member.removed`, `member.role_changed` | Someone joined or left the workspace, or their role changed. |
| `invitation.created` | Someone was invited to the workspace. |

Each request's body is JSON:

```json
{
  "id": "5f0e2c1a-…",
  "type": "status.changed",
  "timestamp": "2026-12-18T15:42:07.000Z",
  "workspace": { "id": "0f6b…", "name": "Acme" },
  "actor": { "kind": "person", "id": "u_81…", "name": "Ana" },
  "data": {
    "document": { "id": "9d2e…", "name": "Checkout", "kind": "design", "url": "https://…" },
    "revision": { "id": "r_5c…" },
    "layers": [
      {
        "id": "12:40",
        "name": "Payment",
        "status": { "id": "ready-for-dev", "name": "Ready for dev" },
        "previousStatus": { "id": "in-review", "name": "In review" }
      }
    ]
  }
}
```

An event names what it's about, with a link people can open, and never carries the document itself. To read the design, use the document API with an [access token](./account#make-an-access-token), or [connect an app](./apps).

Comment events carry the start of the comment, as comment emails do. Turn on **Include the whole comment** to send all of it.

## Check a Request

Requests follow [Standard Webhooks](https://www.standardwebhooks.com), so its libraries for your language check them. Each request carries:

- `webhook-id`: the event's ID, the same on every retry, so you can ignore one you already handled;
- `webhook-timestamp`: when this attempt was sent, in seconds since 1970; refuse one that is more than a few minutes old;
- `webhook-signature`: `v1,` followed by the Base64 HMAC-SHA256 of `<webhook-id>.<webhook-timestamp>.<body>`, keyed with the bytes the secret's Base64 after `whsec_` stands for.

Check the signature against the body exactly as it arrived, before parsing it.

**Rotate secret** makes a new one. For a day, requests also carry a signature from each one it replaced, separated by spaces, so you can switch the receiving service over without missing any. Changing a webhook's address keeps its secret, so add a new webhook instead when someone else runs the new address.

## Delivery and Retries

A request counts as delivered when the address answers with a `2xx` status within 30 seconds. Redirects aren't followed. Otherwise OpenPencil tries again, waiting twice as long each time, from a minute up to four hours, twelve times over about sixteen hours. Events can arrive out of order: compare their `timestamp`.

**Recent deliveries** keeps each delivery for 30 days.

An address that answers `410 Gone` stops receiving at once. One that keeps failing for three days is paused, and the workspace's admins get an email. Turn it back on in **Webhooks** once it works again. What was waiting when a webhook was paused or turned off isn't sent later.
