---
title: Privacy and Usage Stats
description: What OpenPencil sends over the network, why it sends anonymous usage stats, and how to turn every part of it off.
---

<script setup>
import {
  describeBuildFields,
  describePingFields,
  describeReportFields,
  describeUsageEvents
} from '@open-pencil/feedback/contract'

const columns = [
  { key: 'name', label: 'Field', kind: 'code' },
  { key: 'values', label: 'Values', kind: 'description' }
]

function rows(fields, freeForm = 'A version number') {
  return fields.map((field) => ({
    name: field.name,
    description: field.description,
    values: field.values.length > 0 ? field.values.join(', ') : freeForm
  }))
}

const pingRows = rows(describePingFields())
const buildFields = describeBuildFields()
  .map((field) => field.name)
  .join(', ')
const events = describeUsageEvents()
const reportRows = rows(describeReportFields(), 'Free-form')
</script>

# Privacy and Usage Stats

- Your designs, file names, layer names, text, prompts, and keys never leave your device unless you share or sync them yourself, or attach a design to a report you send.
- Official builds send one anonymous ping a day, with no ID. You can turn it off.
- Detailed usage stats are sent only if you say yes when asked, and you can stop at any time.

## Why we collect anything

OpenPencil is built by a small team. We need to know which platforms, file formats, and features people use so we can decide what to build next. We also need to show that OpenPencil is used, because that is what keeps the project funded. A count of active installs and a picture of which features matter answer both questions without knowing anything about you or your work.

## The daily ping

Once a day, an official build sends this to `feedback.openpencil.dev`:

```http
POST https://feedback.openpencil.dev/ping

{ "version": "0.17.0", "platform": "macos", "arch": "arm64", "app": "desktop", "browser": "unknown", "usageStats": "denied", "pingDays": "5-8", "enteredStep": false }
```

<SdkDataTable :columns="columns" :rows="pingRows" />

It carries no ID, so pings from the same install cannot be linked. The answer to the usage stats question is the only way we learn how many people decline, since declining means no usage stats are ever sent. The app stores only the date of its last ping, so it pings once a day, and how many days it has pinged. Only the step that number falls in is sent: 1, 2, 3–4, 5–8, and so on, doubling up to 33–64, then 65+, never the number itself. Every install passes through the steps in order, so the totals per step show whether installs keep coming back or one saved state is launched over and over, without telling installs apart. The server adds one to a counter for that day and build, and one to a counter for that day, app, and step. It also adds one to a counter for that day, the app and platform, the ping's step, and the network the ping came from: the network's number and operator name as Cloudflare reports them, such as a home internet provider, a university, or a cloud host. That tells real people apart from automated installs running in data centers, without anything that identifies a device. The server keeps nothing else. It does not log addresses, and it rejects a ping that carries any other field.

The ping's answer lists messages the app may show, such as a request for donations or an offer to try OpenPencil Cloud: their text, where in the app they appear, how often, and to which builds. A build that shows them decides on the device whether one is due, from how long it has been installed, its version, platform, and whether you are signed in to Cloud, and keeps what you did with each, such as **Not now**, on the device too. None of that goes back with the ping. If you share usage stats, they say when one of these messages showed, was put off, or was followed, by the message's name and where it showed (the events below); the server keeps those only for messages it still serves or the app ships with, such as its donation request. A message's button opens its page with the message's name in the address, so the site's visit counts can tell which message brought someone, without anything about you or your device. A message from the server is text: it cannot run code, show images, or link anywhere but openpencil.dev. The app's own donation request links to the donation page the project names. Builds you compile yourself get no messages from the server.

The ping is on by default. Turn it off in **Settings → Privacy**; the app then shows no messages from the server.

## Usage stats

Usage stats are off until you agree. OpenPencil asks once, in a small prompt that appears after the welcome screen on first launch, or on a later launch if you have not answered, with two equal choices: **No thanks** and **Share stats**. Nothing is selected for you, and you can change your answer later in **Settings → Privacy**.

When you agree, the app creates a random install ID on your device. It is not linked to an account, an email address, or anything else about you. Usage events are sent with it, together with the build fields above (<code>{{ buildFields }}</code>). When you stop sharing, the app deletes the ID; agreeing again creates a new one.

These are all the events the app can send. The service at `feedback.openpencil.dev` checks every event against this list and rejects any event, property, or value that is not on it, so a modified app cannot send anything else through it either.

<template v-for="event in events" :key="event.name">
  <h3><code>{{ event.name }}</code></h3>
  <p>{{ event.description }}</p>
  <SdkDataTable v-if="event.properties.length" :columns="columns" :rows="rows(event.properties, 'A campaign ID')" />
</template>

Accepted events go to [PostHog](https://posthog.com), a product analytics service, on its EU cloud. The request comes from our server, not your device, so PostHog never sees your address. Events create no person profiles and skip location lookups. We keep usage stats for 12 months.

## Error and problem reports

When OpenPencil's own code throws an unexpected error, an official build adds **Report…** to the error notice; errors from browser extensions or without a stack trace get none. If OpenPencil closed unexpectedly after an error, or the desktop app hit an internal error, the next launch offers the same, once. **Help → Report a Problem…** is always there. Both open a form, and nothing is sent until you choose **Send report**. **What will be sent** shows the exact report before it goes. It has:

- For an error: its type and message, scrubbed of keys, tokens, email addresses, and your user name in folder paths, and where in OpenPencil's code it happened. Errors from AI providers, which can quote your prompts, are sent without a message.
- What you write, and an email address if you give one so we can reply.
- The build fields above (<code>{{ buildFields }}</code>), and your install ID if you share usage stats.
- If you leave **Include recent activity** on: the last 50 events from **Settings → Diagnostics**, such as errors, timings, and file formats. They never include chat messages or tool output.
- If you turn on **Attach this document**: the open design as a `.fig` file.

Besides the build fields, a report has these fields:

<SdkDataTable :columns="columns" :rows="reportRows" />

Reports go to `feedback.openpencil.dev`, which passes them to PostHog's error tracking on its EU cloud, without your address, a person profile, or a location lookup, and keeps nothing of them itself. An attached design is stored in Cloudflare R2 in the EU, only the OpenPencil team can open it, and it is deleted after 90 days.

## Turning it all off

- **Settings → Privacy** has a switch for the ping and one for usage stats.
- In the desktop app, starting OpenPencil with `OPENPENCIL_TELEMETRY=0` or `DO_NOT_TRACK=1` in its environment turns off both.
- Only official releases send anything. Development servers, self-built apps, and forks send nothing, because the switch that enables sending is set only when we build a release.

## Other network requests

OpenPencil is local-first, but some features reach the network. The desktop app checks for updates on startup unless you turn that off in **Settings → General**. **Help → Check for Updates…** still checks. Everything else below connects only when you use that feature, and only to the service named.

| Feature                 | Where it connects                                                                                                                                                                                                                                           |
| ----------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Update checks (desktop) | GitHub Releases, for the latest version number                                                                                                                                                                                                              |
| AI chat and image tools | The provider you configure, with your own key; the model list comes from models.dev. With **OpenPencil Cloud** as the provider, the AI service your Cloud server names, with a token for your workspace                                                     |
| Community libraries     | OpenPencil Cloud, without an account, for the libraries its community gallery publishes, when **Assets**, **Manage libraries**, or an AI agent lists libraries |
| Collaboration rooms     | Other people in the room directly; public brokers introduce peers, and a TURN relay carries traffic when a direct connection is not possible                                                                                                                |
| Cloud storage           | The storage provider you configure                                                                                                                                                                                                                          |
| Fonts                   | Google Fonts and Fontsource, and Bunny Fonts and Fontshare once turned on in **Settings → Fonts**, which can supply a font a document uses that is not installed. A request to Google Fonts can name characters the text uses. In the browser, the lists of Google's and Fontshare's fonts come through the Cloud server the editor is on, or OpenPencil Cloud                                                                                                                                                                                 |
| Icons                   | The Iconify API, when you search or insert icons                                                                                                                                                                                                            |
| Icons in imported HTML  | jsDelivr, for an index of icons, and the Iconify API, for the candidate icons an inline SVG is compared with, by name (the SVG is never sent), when you import HTML; turn it off in **Settings → Editor**, or pass `--no-icon-names` to `openpencil import` |
| Open from URL           | The address you open, and the stylesheets, fonts, and pictures its page links, fetched from your device |
| Stock photos            | Unsplash or Pexels, with your own key, when you search them or place one of their photos                                                                                                                                                                    |

The app, the feedback service, and this page are open source. The event list lives in [`packages/feedback/src/contract`](https://github.com/open-pencil/open-pencil/tree/master/packages/feedback/src/contract), and the tables above are generated from it.
