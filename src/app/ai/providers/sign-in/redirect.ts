import { listen } from '@tauri-apps/api/event'
import * as v from 'valibot'

import { IS_TAURI } from '@open-pencil/core/constants'
import { createDeferred } from '@open-pencil/std/async'

import { openExternalLink } from '@/app/shell/ui'
import { WEB_APP_ORIGIN } from '@/constants'

import { callbackOutcome, type CallbackOutcome, type SignInCallback } from './attempt'

/** Emitted by the desktop shell for an `openpencil://oauth/<provider>?…` link. */
const OAUTH_CALLBACK_EVENT = 'oauth-callback'
const POPUP_FEATURES = 'popup,width=520,height=720'

/** What the desktop shell forwards from an `openpencil://oauth/<provider>?…` link. */
const oauthCallbackSchema = v.object({ provider: v.string(), query: v.string() })

/**
 * Where a provider's redirect comes back: `/oauth/<provider>.html` relays it over the
 * `open-pencil:<provider>-oauth` channel in the browser, and `/oauth/<provider>-desktop.html`,
 * on the web app, opens `openpencil://oauth/<provider>` for the desktop app. Both are in `public/`.
 */
export interface RedirectTarget {
  /** Lowercase letters only, as the desktop shell's link parser takes them. */
  provider: string
  /** How long the redirect may take before the attempt counts as expired. */
  lifetimeMs: number
}

/**
 * The page a provider's redirect returns to: this origin's in the browser, and the web app's for
 * the desktop app, which a provider cannot redirect to directly.
 */
export function redirectURL({ provider }: RedirectTarget): string {
  return IS_TAURI
    ? new URL(`/oauth/${provider}-desktop.html`, WEB_APP_ORIGIN).href
    : new URL(`/oauth/${provider}.html`, window.location.origin).href
}

/** The redirect of the attempt `state` names, or its expiry when its lifetime passes. */
function pendingRedirect(state: string, lifetimeMs: number) {
  const received = createDeferred<CallbackOutcome>()
  const timer = setTimeout(() => received.resolve({ kind: 'expired' }), lifetimeMs)
  const receive = (query: string) => {
    const outcome = callbackOutcome(query, state)
    if (outcome) received.resolve(outcome)
  }
  return { received, receive, stop: () => clearTimeout(timer) }
}

/**
 * Opens a new sign-in popup cut off from this tab, so the authorization page, which any MCP server
 * may name, cannot navigate the editor through `window.opener`. A new window holds a blank page of
 * this origin until it navigates, so the assignment always lands.
 */
function openPopup(url: string, name: string): Window | null {
  const opened = window.open(url, name, POPUP_FEATURES)
  if (opened) opened.opener = null
  return opened
}

/**
 * A popup that returns to this origin, whose callback page relays the redirect query. The popup
 * opens before anything is awaited, or the browser blocks it.
 */
function popupCallback(
  state: string,
  { provider, lifetimeMs }: RedirectTarget
): Promise<SignInCallback | { failure: 'blocked' }> {
  const name = `open-pencil-${provider}`
  const opened = openPopup('', name)
  if (!opened) return Promise.resolve({ failure: 'blocked' })
  let popup = opened
  const { received, receive, stop } = pendingRedirect(state, lifetimeMs)
  const channel = new BroadcastChannel(`open-pencil:${provider}-oauth`)
  channel.addEventListener('message', (event: MessageEvent<unknown>) => {
    if (typeof event.data === 'string') receive(event.data)
  })
  return Promise.resolve({
    open: (url) => {
      // A closed popup opens again, cut off like the first; an open one, by now perhaps on the
      // authorization server's origin, is sent back to the page.
      if (popup.closed) {
        popup = openPopup(url, name) ?? popup
      } else {
        popup.location.href = url
        popup.focus()
      }
    },
    wait: () => received.promise,
    close: () => {
      stop()
      channel.close()
      popup.close()
    }
  })
}

/**
 * The system browser, whose hosted callback page opens an `openpencil://oauth/<provider>` link;
 * the desktop shell forwards its query as an `oauth-callback` event.
 */
async function deepLinkCallback(
  state: string,
  { provider, lifetimeMs }: RedirectTarget
): Promise<SignInCallback> {
  const { received, receive, stop } = pendingRedirect(state, lifetimeMs)
  const unlisten = await listen<unknown>(OAUTH_CALLBACK_EVENT, (event) => {
    const callback = v.safeParse(oauthCallbackSchema, event.payload)
    if (callback.success && callback.output.provider === provider) {
      receive(callback.output.query)
    }
  })
  return {
    open: openExternalLink,
    wait: () => received.promise,
    close: () => {
      stop()
      unlisten()
    }
  }
}

/**
 * Readies the redirect for an attempt whose authorization page sends it to `redirectURL(target)`.
 * Call it before anything is awaited: in the browser it opens the popup within the click.
 */
export function redirectCallback(
  state: string,
  target: RedirectTarget
): Promise<SignInCallback | { failure: 'blocked' }> {
  return IS_TAURI ? deepLinkCallback(state, target) : popupCallback(state, target)
}
