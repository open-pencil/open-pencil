import { createDeferred } from '@open-pencil/std/async'

import { createEmbedPort, type EmbedHandlers, type EmbedListener, type EmbedPeer } from './port'
import { frameEvents, frameMethods, pageMethods, type PageMethods } from './protocol'

export type ConnectFrameOptions = {
  /** The origin the frame is served from, which it must answer from. */
  origin: string
  /** The page's window, where the frame's messages arrive; `window` unless given. */
  listener?: EmbedListener
  /** Keeps a document the page opened with `save`; without it, the frame's saves are refused. */
  save?: NonNullable<EmbedHandlers<PageMethods>['save']>
}

/**
 * The page's side of an OpenPencil frame. Connect before the frame loads, since the frame says
 * `ready` once, and give the frame's address `?embedder=` with this page's origin.
 */
export function connectOpenPencilFrame(
  frame: { readonly contentWindow: EmbedPeer | null },
  { origin, listener = window, save }: ConnectFrameOptions
) {
  const { contentWindow } = frame
  if (!contentWindow) throw new Error('The frame is not in a document')
  const port = createEmbedPort({
    listener,
    peer: contentWindow,
    origin,
    local: pageMethods,
    remote: frameMethods,
    heard: frameEvents,
    told: {},
    handlers: { save }
  })
  const ready = createDeferred<undefined>()
  const stopReady = port.on('ready', () => ready.resolve(undefined))
  return {
    /** Settles once the frame listens. */
    ready: ready.promise.finally(stopReady),
    /** Opens `file` in the frame; with `save`, the frame saves it through this page's `save`. */
    open: (file: File, options: { save?: boolean } = {}) =>
      port.request('open', { file, save: options.save ?? false }),
    /** The open document as a `.fig` file. */
    export: async () => (await port.request('export')).file,
    /** Hears the frame's `opened` and `edited`; returns a function that stops. */
    on: port.on,
    close: port.close
  }
}

export type OpenPencilFrame = ReturnType<typeof connectOpenPencilFrame>
