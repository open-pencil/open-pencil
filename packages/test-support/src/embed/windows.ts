type Listener = (event: MessageEvent) => void

/** A window that other fake windows post to, which hears them as a browser window would. */
export class FakeWindow {
  readonly #listeners = new Set<Listener>()
  readonly posted: Array<{ message: unknown; targetOrigin: string }> = []

  constructor(readonly origin: string) {}

  addEventListener(_type: 'message', listener: Listener) {
    this.#listeners.add(listener)
  }

  removeEventListener(_type: 'message', listener: Listener) {
    this.#listeners.delete(listener)
  }

  get listening() {
    return this.#listeners.size
  }

  /** Hears `message` as posted by `source` from `origin`. */
  receive(message: unknown, source: unknown, origin: string) {
    const event = new MessageEvent('message', { data: message, origin })
    Object.defineProperty(event, 'source', { value: source })
    for (const listener of this.#listeners) listener(event)
  }
}

export type FakePeer = { postMessage(message: unknown, targetOrigin: string): void }

/**
 * The windows a page and its frame hold of each other. A message reaches the other window only
 * when its target origin is that window's, as in a browser, and carries the sender as its source.
 */
export function pair(page: FakeWindow, frame: FakeWindow) {
  const deliver = (to: FakeWindow, from: () => FakePeer, fromOrigin: string): FakePeer => ({
    postMessage(message, targetOrigin) {
      to.posted.push({ message, targetOrigin })
      if (targetOrigin === to.origin) queueMicrotask(() => to.receive(message, from(), fromOrigin))
    }
  })
  // Each side's messages come from the window the other side holds of it.
  const toPage: FakePeer = deliver(page, () => toFrame, frame.origin)
  const toFrame: FakePeer = deliver(frame, () => toPage, page.origin)
  return { toPage, toFrame }
}

/** Waits for the messages already posted to arrive and be answered. */
export async function settle() {
  for (let turn = 0; turn < 10; turn++) await Promise.resolve()
}
