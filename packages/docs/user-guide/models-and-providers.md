---
pageClass: guide
title: Models and Providers
description: Which AI providers the chat works with, what works in the browser and in the desktop app, and what to do when a provider can't be reached.
---

<script setup>
import ModelProviders from '#docs/theme/components/ModelProviders.vue'
</script>

# Models and Providers

The [AI chat](./ai-chat) uses a model you connect: a [coding agent](./coding-agents) you already have, an API key from a provider, your [OpenPencil Cloud](/cloud/ai) account, or your own server. With an API key or your own server, requests go straight from the app to the provider, and a coding agent uses its own connection. OpenPencil Cloud's AI goes through Cloud's own service, which forwards each request to the model provider it uses.

Add a model from **Settings → Models**, or let guided setup do it. On a fresh install, signing in to OpenPencil Cloud with a plan that includes AI sets it up by itself; a model you already set up stays as it is.

Guided setup also gives each kind of work the model the provider recommends for it, unless what you have already assigned still works: **Design agent** runs the chat, **Review** critiques designs from screenshots, **Fast tasks** does quick work such as naming chats, and **Vision** reads images. Vision is set up only when you say you want to work with images. A coding agent that says it reads images, such as Claude Code or Codex, reads them itself when it is the Design agent. A provider whose main model reads no images, such as DeepSeek or Z.ai, reviews designs, and reads images when you ask for that, with one of its models that does, where it has one. You can change any of them under **Assignments** in **Settings → Models**.

## Providers

<ModelProviders />

**OpenAI-compatible** fits most other services and local servers, with a switch between the Completions and Responses APIs. **Anthropic-compatible** fits services that speak Anthropic's Messages API. Enter the base URL, the key, and the model ID your server expects.

With **OpenRouter** you can also sign in instead of pasting a key.

**ChatGPT** uses your ChatGPT plan instead of an API key, and its replies count toward the plan's limits. It's in the desktop app only. Signing in opens the browser and comes back to the app on `localhost:1455`, the only address OpenAI accepts, so close a running `codex login` first. The sign-in renews itself, and the list of models comes from your account. On a paid plan, the chat can also generate images with it, and each one counts against the plan's image limits.

**OpenCode Go** uses your [OpenCode Go](https://opencode.ai/docs/console/go/) subscription with an API key from the OpenCode Console, and its replies count toward the plan's limits. It's in the desktop app only, since OpenCode answers no requests from a browser. Each chat is its own session to OpenCode, which keeps its prompt cache.

## In the Browser and in the Desktop App

The desktop app can reach any provider, and keeps keys in your system's credential store. It also offers what the browser can't: coding agents, signing in with ChatGPT, and OpenCode Go.

The web app sends requests from the browser, so the provider has to allow that (CORS). The built-in providers do; for your own server or another service, check before relying on it.

When the web app shows **"Could not reach this endpoint from the browser"**, the request never got an answer the browser would accept. Either the provider doesn't allow browser requests, or it does but leaves the permission off its error responses, so a wrong key or model name looks the same. Try the same settings in the desktop app: if they work there, the provider blocks the browser. [Testing a Model Provider](/development/testing-model-providers) shows how to check a provider yourself.

## Choose a Model

The chat works by calling tools, so a model has to support **tool calling**, and stream it reliably; models differ here even on the same provider. Add **vision** to let the chat look at images and check its own work.

Reasoning models can spend their whole output budget thinking. If a model stops without doing anything, raise its **Max output tokens**, or lower its **Thinking level**.

Each step of a reply sends the conversation and the tool descriptions again, so long replies use many input tokens. **Maximum steps per message**, under **Chat** in **Settings → Models**, caps that for the built-in AI, while coding agents set their own limits; see [While the AI Works](./ai-chat#while-the-ai-works).

## Keep Your Keys Safe

In the browser, keys are kept in encrypted browser storage so you don't enter them again; Settings can keep them for the session only instead. The desktop app uses your system's credential store. A key stored in the browser can still be used by scripts running on the page, so prefer scoped keys with spending limits where the provider offers them.
