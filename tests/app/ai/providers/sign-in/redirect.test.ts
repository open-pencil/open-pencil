import { afterEach, beforeEach, expect, test } from 'bun:test'

import { asDouble } from '@open-pencil/test-support/doubles'

import { redirectCallback, type RedirectTarget } from '@/app/ai/providers/sign-in/redirect'

const TARGET: RedirectTarget = { provider: 'redirecttest', lifetimeMs: 60_000 }
const realWindow = Reflect.getOwnPropertyDescriptor(globalThis, 'window')
beforeEach(() => {
  Reflect.defineProperty(globalThis, 'window', {
    configurable: true,
    value: { open: () => asDouble<Window>({ close: () => undefined }) }
  })
})
afterEach(() => {
  if (realWindow) Reflect.defineProperty(globalThis, 'window', realWindow)
  else Reflect.deleteProperty(globalThis, 'window')
})

/** One tab's sign-in, waiting for the redirect that names `state`. */
async function waiting(state: string) {
  const callback = await redirectCallback(state, TARGET)
  if ('failure' in callback) throw new Error('The popup was blocked')
  return callback
}

test('a redirect ends only the sign-in it names when two tabs sign in at once', async () => {
  const first = await waiting('first')
  const second = await waiting('second')
  const channel = new BroadcastChannel('open-pencil:redirecttest-oauth')
  // A BroadcastChannel reaches only this origin's documents, so its postMessage takes no target origin.
  // oxlint-disable-next-line unicorn/require-post-message-target-origin
  const relay = (query: string) => channel.postMessage(query)
  try {
    // Every tab hears both redirects, as the callback page broadcasts them.
    relay('?code=2&state=second')
    expect(await second.wait()).toEqual({ kind: 'code', code: '2' })
    relay('?code=1&state=first')
    expect(await first.wait()).toEqual({ kind: 'code', code: '1' })
  } finally {
    channel.close()
    first.close()
    second.close()
  }
})
