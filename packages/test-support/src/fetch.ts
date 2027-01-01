import { onTestFinished, spyOn } from 'bun:test'

/** Answers a request by its URL, whichever way the caller named it; a relative one is on localhost. */
type RouteHandler = (
  url: URL,
  init: BunFetchRequestInit | undefined,
  input: string | URL | Request
) => Response | Promise<Response>

/**
 * Bun augments the global `fetch` with a `preconnect` namespace, so a bare async function is not
 * a `typeof fetch`. Wrap a request handler to get a stub that satisfies the full global shape.
 */
export function fetchStub(
  handler: (input: string | URL | Request, init?: BunFetchRequestInit) => Promise<Response>
): typeof fetch {
  return Object.assign(handler, { preconnect: fetch.preconnect })
}

/** A `fetch` that hands `handler` the URL asked for. */
export function routeStub(handler: RouteHandler): typeof fetch {
  return fetchStub(async (input, init) =>
    handler(
      new URL(input instanceof Request ? input.url : String(input), 'http://localhost'),
      init,
      input
    )
  )
}

/**
 * Answers the global `fetch` with `handler` until the running test finishes. Call it from a test
 * or `beforeEach`, never `beforeAll`, which would restore the real one before the first test.
 */
export function stubGlobalFetch(handler: RouteHandler) {
  const stub = spyOn(globalThis, 'fetch').mockImplementation(routeStub(handler))
  onTestFinished(() => {
    stub.mockRestore()
  })
  return stub
}
