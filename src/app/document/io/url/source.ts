import { remoteFileTitle } from '@open-pencil/core/io/remote'
import type { DesignViewport } from '@open-pencil/dom-css'
import { untilAborted } from '@open-pencil/std/timing'
import { messageStores } from '@open-pencil/vue/i18n'

import { loadHTMLImporter } from '@/app/document/io/importer'
import type { RenderedWebPage } from '@/app/document/io/url/render/page'

/** A web page to import: where it lives, and how its HTML is had. */
export interface WebPageRequest {
  url: string
  title: string
  /** The window the page is laid out in; a laptop's when not given. */
  viewport?: DesignViewport
  /** Renders the page in the desktop app first, so its scripts build it. */
  render?: boolean
  /** The page has no HTML but what rendering it gives, as when its site let only a browser in. */
  rendersOnly?: boolean
  /** The HTML its server sent, which stands in when the page is not rendered. */
  html: () => Promise<string>
}

/** A web page's HTML, what it is called, and the address its links resolve against. */
export interface WebPageSource {
  html: string
  title: string
  url: string
}

/**
 * The page as its scripts build it, rendered by the desktop app, or null when it cannot be,
 * including when the renderer fails to load; the HTML its server sent then stands in. The renderer
 * and the scripts it runs in the page are loaded only when a page is rendered.
 */
async function renderedPage(
  url: string,
  viewport: DesignViewport | undefined,
  signal?: AbortSignal
): Promise<RenderedWebPage | null> {
  try {
    const until = <T>(work: Promise<T>) => (signal ? untilAborted(work, signal) : work)
    const { renderWebPage } = await until(import('@/app/document/io/url/render/page'))
    const size = viewport ?? (await until(loadHTMLImporter())).HTML_IMPORT_VIEWPORT
    return await renderWebPage(url, size, signal)
  } catch {
    signal?.throwIfAborted()
    return null
  }
}

/**
 * A web page's HTML as its scripts built it when it is rendered, or else as its server sent it.
 * `rendering` is told before the page renders, which takes a while.
 */
export async function webPageSource(
  page: WebPageRequest,
  signal?: AbortSignal,
  rendering?: () => void
): Promise<WebPageSource> {
  if (page.render) {
    rendering?.()
    const rendered = await renderedPage(page.url, page.viewport, signal)
    if (rendered) {
      // A page its scripts sent elsewhere is named after where it ended up.
      return {
        html: rendered.html,
        title: remoteFileTitle(new URL(rendered.url)),
        url: rendered.url
      }
    }
  }
  if (page.rendersOnly) throw new Error(messageStores.files.get().openURLRenderRefused)
  return { html: await page.html(), title: page.title, url: page.url }
}
