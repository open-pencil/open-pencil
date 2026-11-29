import * as v from 'valibot'

import { errorMessage } from '@open-pencil/std/errors'
import { randomHex } from '@open-pencil/std/random'

import { EMBED_PROTOCOL_VERSION, type EventSpecs, type MethodSpecs } from './protocol'

const versionSchema = v.literal(EMBED_PROTOCOL_VERSION)

/** Any message of the protocol: a request, its reply, or an event. */
const embedMessageSchema = v.union([
  v.object({ openpencil: versionSchema, id: v.string(), method: v.string(), params: v.unknown() }),
  // Failures come before answers: an answer's `result` may be missing, so a failure would match it.
  v.object({ openpencil: versionSchema, reply: v.string(), error: v.string() }),
  v.object({ openpencil: versionSchema, reply: v.string(), result: v.unknown() }),
  v.object({ openpencil: versionSchema, event: v.string(), data: v.unknown() })
])

type EmbedMessage = v.InferOutput<typeof embedMessageSchema>

/** The window a side listens on: its own. */
export interface EmbedListener {
  addEventListener(type: 'message', listener: (event: MessageEvent) => void): void
  removeEventListener(type: 'message', listener: (event: MessageEvent) => void): void
}

/** The window on the other side, which a side posts to and hears from. */
export type EmbedPeer = { postMessage(message: unknown, targetOrigin: string): void }

type Params<M extends MethodSpecs, K extends keyof M> = v.InferInput<M[K]['params']>
type Result<M extends MethodSpecs, K extends keyof M> = v.InferOutput<M[K]['result']>

/** How a side answers the other's requests; a request with no handler is refused. */
export type EmbedHandlers<M extends MethodSpecs> = {
  [K in keyof M]?: (
    params: v.InferOutput<M[K]['params']>
  ) => Promise<v.InferInput<M[K]['result']>> | v.InferInput<M[K]['result']>
}

/** The other side refused a request, with its reason. */
export class EmbedRequestError extends Error {
  constructor(
    readonly method: string,
    message: string
  ) {
    super(message)
    this.name = 'EmbedRequestError'
  }
}

export type EmbedPortOptions<
  Local extends MethodSpecs,
  Remote extends MethodSpecs,
  Heard extends EventSpecs,
  Told extends EventSpecs
> = {
  listener: EmbedListener
  peer: EmbedPeer
  /** The other side's origin: the only one heard from and the only one posted to. */
  origin: string
  local: Local
  remote: Remote
  heard: Heard
  told: Told
  handlers: EmbedHandlers<Local>
}

/**
 * One side of the protocol: it answers the other side's requests with `handlers`, sends its own
 * with `request`, and tells and hears events. Only messages `peer` posts from `origin` are read,
 * and every message goes to `origin` alone, never `*`.
 */
export function createEmbedPort<
  Local extends MethodSpecs,
  Remote extends MethodSpecs,
  Heard extends EventSpecs,
  Told extends EventSpecs
>(options: EmbedPortOptions<Local, Remote, Heard, Told>) {
  const { listener, peer, origin, local, remote, heard, handlers } = options
  const pending = new Map<
    string,
    { method: string; resolve: (value: unknown) => void; reject: (error: Error) => void }
  >()
  const listeners = new Map<keyof Heard, Set<(data: never) => void>>()
  // Ids start with this connection's own prefix, so a late reply to a connection the page closed
  // can never settle a request of the one that replaced it.
  const idPrefix = randomHex(8)
  let nextId = 0
  let closed = false

  const post = (message: EmbedMessage) => {
    if (!closed) peer.postMessage(message, origin)
  }

  async function answer(id: string, method: string, params: unknown) {
    const spec = Object.hasOwn(local, method) ? local[method] : undefined
    const handler = spec ? handlers[method] : undefined
    if (!spec || !handler) {
      post({ openpencil: EMBED_PROTOCOL_VERSION, reply: id, error: `${method} is not available` })
      return
    }
    const input = v.safeParse(spec.params, params)
    if (!input.success) {
      post({ openpencil: EMBED_PROTOCOL_VERSION, reply: id, error: `${method} got bad arguments` })
      return
    }
    try {
      const result: unknown = await handler(input.output)
      post({ openpencil: EMBED_PROTOCOL_VERSION, reply: id, result })
    } catch (error) {
      post({ openpencil: EMBED_PROTOCOL_VERSION, reply: id, error: errorMessage(error) })
    }
  }

  function settle(reply: string, outcome: { result: unknown } | { error: string }) {
    const request = pending.get(reply)
    if (!request) return
    pending.delete(reply)
    if ('error' in outcome) {
      request.reject(new EmbedRequestError(request.method, outcome.error))
      return
    }
    const result = v.safeParse(remote[request.method].result, outcome.result)
    if (result.success) request.resolve(result.output)
    else request.reject(new EmbedRequestError(request.method, `${request.method} answered badly`))
  }

  function hear(event: string, data: unknown) {
    const schema = Object.hasOwn(heard, event) ? heard[event] : undefined
    const subscribers = listeners.get(event)
    if (!schema || !subscribers) return
    const parsed = v.safeParse(schema, data)
    if (!parsed.success) return
    for (const subscriber of subscribers) subscriber(parsed.output as never)
  }

  function onMessage(event: MessageEvent) {
    if (event.origin !== origin || event.source !== peer) return
    const parsed = v.safeParse(embedMessageSchema, event.data)
    if (!parsed.success) return
    const message = parsed.output
    if ('method' in message) void answer(message.id, message.method, message.params)
    else if ('reply' in message) settle(message.reply, message)
    else hear(message.event, message.data)
  }

  listener.addEventListener('message', onMessage)

  /** Asks the other side; rejects with `EmbedRequestError` when it refuses. */
  const request = <K extends keyof Remote & string>(
    method: K,
    ...[params]: object extends Params<Remote, K> ? [Params<Remote, K>?] : [Params<Remote, K>]
  ): Promise<Result<Remote, K>> => {
    if (closed) return Promise.reject(new EmbedRequestError(method, 'The connection is closed'))
    const id = `${idPrefix}-${nextId++}`
    const answered = new Promise<Result<Remote, K>>((resolve, reject) => {
      pending.set(id, { method, resolve: resolve as (value: unknown) => void, reject })
    })
    try {
      post({ openpencil: EMBED_PROTOCOL_VERSION, id, method, params: params ?? {} })
    } catch (error) {
      // The browser could not copy the arguments; nothing was sent, so nothing will answer.
      pending.delete(id)
      return Promise.reject(new EmbedRequestError(method, errorMessage(error)))
    }
    return answered
  }

  /** Tells the other side an event. */
  const tell = <K extends keyof Told & string>(event: K, data: v.InferInput<Told[K]>) => {
    post({ openpencil: EMBED_PROTOCOL_VERSION, event, data })
  }

  /** Hears an event from the other side; returns a function that stops. */
  const on = <K extends keyof Heard & string>(
    event: K,
    subscriber: (data: v.InferOutput<Heard[K]>) => void
  ): (() => void) => {
    const subscribers = listeners.get(event) ?? new Set()
    listeners.set(event, subscribers)
    subscribers.add(subscriber)
    return () => subscribers.delete(subscriber)
  }

  /** Stops listening; requests still waiting are refused. */
  const close = () => {
    if (closed) return
    closed = true
    listener.removeEventListener('message', onMessage)
    for (const [, waiting] of pending) {
      waiting.reject(new EmbedRequestError(waiting.method, 'The connection is closed'))
    }
    pending.clear()
  }

  return { request, tell, on, close }
}

export type EmbedPort<
  Local extends MethodSpecs,
  Remote extends MethodSpecs,
  Heard extends EventSpecs,
  Told extends EventSpecs
> = ReturnType<typeof createEmbedPort<Local, Remote, Heard, Told>>
