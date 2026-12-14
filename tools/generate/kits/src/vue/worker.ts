/**
 * Renders a Vue kit's page in a realm of its own: it gives itself a browser's globals, loads the
 * page and the kit's modules through Vite as the app compiles its components, mounts it, and
 * posts the markup back.
 */
import { installBrowserGlobals } from '../dom/globals'
import type { RenderReply, RenderRequest } from '../kit'

// Vue's runtime takes the `document` it renders into as it loads, and Bun loads it, a CommonJS
// module, while linking whatever imports it: the renderer loads once the globals are in place.
installBrowserGlobals()

// `self` is the page's window now; the worker's own scope still receives the request.
globalThis.onmessage = async (event: MessageEvent<RenderRequest>) => {
  const { render } = await import('./render')
  const reply: RenderReply = await render(event.data).then(
    (html) => ({ html }),
    (error: unknown) => ({
      error: error instanceof Error ? (error.stack ?? error.message) : String(error)
    })
  )
  postMessage(reply)
}
