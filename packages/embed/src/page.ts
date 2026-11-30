import { withQuery } from 'ufo'

import { toError } from '@open-pencil/std/errors'

import {
  createEmbedPort,
  type EmbedHandlers,
  type EmbedListener,
  type EmbedPeer,
  type EmbedPort
} from './port'
import {
  frameEvents,
  frameMethods,
  pageMethods,
  type FrameEvents,
  type FrameMethods,
  type PageMethods
} from './protocol'

export type ConnectOptions = {
  /**
   * Keeps a document opened with `save`: called when the document is saved in the frame, from
   * the menu, the keyboard, autosave, or before a tab closes. The frame counts it saved once this
   * returns, so throw when it was not kept. Without it, the frame's saves are refused.
   */
  save?: NonNullable<EmbedHandlers<PageMethods>['save']>
  /** Stops waiting for the frame, and closes the connection. */
  signal?: AbortSignal
  /** The page's window, where the frame's messages arrive; `window` unless given. */
  listener?: EmbedListener
}

type PagePort = EmbedPort<PageMethods, FrameMethods, FrameEvents, Record<never, never>>

/** The page's handle on a connected OpenPencil frame. */
export type OpenPencilEditor = {
  /** Opens `file` in the frame; with `save`, the frame saves it through the page's `save`. */
  open: (file: File, options?: { save?: boolean }) => Promise<object>
  /** The open document as a `.fig` file, which the frame counts as saved, as a download. */
  export: () => Promise<File>
  /** Hears the frame's `opened` and `edited`; returns a function that stops. */
  on: PagePort['on']
  /** Stops talking to the frame; requests still waiting are refused. */
  close: () => void
}

/** A frame as `connectOpenPencil` needs it: its window and its address. */
export type OpenPencilFrameElement = {
  readonly contentWindow: EmbedPeer | null
  readonly src: string
}

function connectTo(
  frameWindow: EmbedPeer,
  origin: string,
  { save, signal, listener = window }: ConnectOptions
): Promise<OpenPencilEditor> {
  const port: PagePort = createEmbedPort({
    listener,
    peer: frameWindow,
    origin,
    local: pageMethods,
    remote: frameMethods,
    heard: frameEvents,
    told: {},
    handlers: { save }
  })
  const editor: OpenPencilEditor = {
    open: (file, options = {}) => port.request('open', { file, save: options.save ?? false }),
    export: async () => (await port.request('export')).file,
    on: port.on,
    close: port.close
  }
  // Asks now, in case the frame already listens, and again each time it says it started: a
  // request posted before the frame loaded never reached it.
  return new Promise((resolve, reject) => {
    let settled = false
    const finish = (outcome: () => void) => {
      if (settled) return
      settled = true
      stopHearing()
      signal?.removeEventListener('abort', abort)
      outcome()
    }
    const abort = () =>
      finish(() => {
        port.close()
        reject(toError(signal?.reason))
      })
    const attempt = () => {
      // A request the frame never heard is refused at close; the next attempt asks again.
      port
        .request('connect')
        .then(() => finish(() => resolve(editor)))
        .catch(() => undefined)
    }
    const stopHearing = port.on('ready', attempt)
    if (signal?.aborted) {
      abort()
      return
    }
    signal?.addEventListener('abort', abort)
    attempt()
  })
}

/**
 * Connects to an OpenPencil frame the page already has, whose `src` names this page's origin as
 * `embedder`; resolves once the frame answers, whether it loaded before or after.
 */
export function connectOpenPencil(
  frame: OpenPencilFrameElement,
  options: ConnectOptions = {}
): Promise<OpenPencilEditor> {
  const { contentWindow } = frame
  if (!contentWindow) return Promise.reject(new Error('The frame is not in a document'))
  return connectTo(contentWindow, new URL(frame.src).origin, options)
}

function elementOf(target: string | Element): Element {
  if (typeof target !== 'string') return target
  const found = document.querySelector(target)
  if (!found) throw new Error(`No element matches ${target}`)
  return found
}

/**
 * Replaces `target`, an element or a selector, with an OpenPencil frame at `url` that names this
 * page as its `embedder`, and resolves once the frame answers.
 */
export async function embedOpenPencil(
  target: string | Element,
  url: string | URL,
  options: ConnectOptions = {}
): Promise<OpenPencilEditor & { iframe: HTMLIFrameElement }> {
  const element = elementOf(target)
  const address = withQuery(String(url), { embedder: location.origin })
  const iframe = document.createElement('iframe')
  if (element.id) iframe.id = element.id
  iframe.title = 'OpenPencil'
  element.replaceWith(iframe)
  const { contentWindow } = iframe
  if (!contentWindow) throw new Error('The frame is not in a document')
  // Listening before the frame has an address, so its first message is heard.
  const connecting = connectTo(contentWindow, new URL(address).origin, options)
  iframe.src = address
  return { ...(await connecting), iframe }
}
