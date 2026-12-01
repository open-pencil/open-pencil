import { getQuery, parseURL } from 'ufo'

import { createEmbedPort, type EmbedHandlers, type EmbedListener, type EmbedPeer } from './port'
import { frameEvents, frameMethods, pageMethods, type FrameMethods } from './protocol'

/**
 * The origin of the page an OpenPencil frame answers, from the frame's own address: its last
 * `embedder` parameter, as the browser writes origins, or null when it names none or names more
 * than an `http:` or `https:` origin. Credentials, a path, a query, or a fragment after the origin
 * are refused rather than dropped, so a typo cannot widen who the frame answers.
 */
export function readEmbedderOrigin(search: string): string | null {
  const value = getQuery(search).embedder
  const given = Array.isArray(value) ? value.at(-1) : value
  if (typeof given !== 'string') return null
  const { protocol, auth, host, pathname, search: query, hash } = parseURL(given)
  if (protocol !== 'https:' && protocol !== 'http:') return null
  if (auth || !host || (pathname !== '' && pathname !== '/') || query || hash) return null
  // Written as the browser writes origins, which is what a message's origin is compared with.
  return URL.canParse(given) ? new URL(given).origin : null
}

export type ServeEmbedderOptions = {
  /** The page's origin, as `readEmbedderOrigin` reads it. */
  origin: string
  /** The frame's own window. */
  listener: EmbedListener
  /** The page around the frame: the frame's `parent`. */
  page: EmbedPeer
  /**
   * What this frame can do besides `connect`, which it always answers; whatever it leaves out,
   * the page is told is not available.
   */
  handlers: Omit<EmbedHandlers<FrameMethods>, 'connect'>
}

/**
 * The frame's side: answers the page's requests, asks the page to keep a file, and tells it
 * what happens. It says `ready` as soon as it listens, so a page that connected before the frame
 * loaded connects again.
 */
export function serveEmbedder({ origin, listener, page, handlers }: ServeEmbedderOptions) {
  const port = createEmbedPort({
    listener,
    peer: page,
    origin,
    local: frameMethods,
    remote: pageMethods,
    heard: {},
    told: frameEvents,
    handlers: { ...handlers, connect: () => ({}) }
  })
  port.tell('ready', {})
  return port
}

export type EmbedderConnection = ReturnType<typeof serveEmbedder>
