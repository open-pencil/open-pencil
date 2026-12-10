import { htmlImportPageName } from '@open-pencil/core/io/formats/html/naming'
import type { WebPageImporter } from '@open-pencil/core/tools'

import { buildHTMLLayers } from '@/app/document/io/importer'
import { fetchWebAddress } from '@/app/document/io/url/open'
import { webPageSource } from '@/app/document/io/url/source'
import { importIconMatcher } from '@/app/editor/icons/provider'
import { documentStores } from '@/app/tabs'
import { IS_TAURI } from '@/constants'

/** What an address holds instead of a page, and the tool that takes it. */
const NOT_A_PAGE = {
  document: 'a design document, which opens with File › Open from URL',
  svg: 'an SVG, which import_svg takes as markup',
  image: 'a picture, which set_image_fill takes'
} as const

/**
 * Reads web pages for `import_web_page` as File › Open from URL does: the page as the desktop
 * app renders it, its scripts run, or else the HTML its server sent, laid out with the files it
 * links and built as layers in a frame that keeps its address. Its icons are named with the
 * renderer of the document the page goes into.
 */
export const appWebPageImporter: WebPageImporter = {
  async import({ url, viewport, target, signal }) {
    // The document the page goes into, found by its graph rather than as the active tab, which
    // may have changed: its renderer names the page's icons.
    const store = documentStores().find((candidate) => candidate.graph === target)
    const remote = await fetchWebAddress(new URL(url), signal)
    if (remote.kind !== 'html') throw new Error(`It holds ${NOT_A_PAGE[remote.kind]}.`)
    const page = await webPageSource(
      {
        url: remote.url,
        title: remote.title,
        viewport,
        render: IS_TAURI,
        rendersOnly: remote.rendersOnly,
        html: async () => new TextDecoder().decode(remote.bytes)
      },
      signal
    )
    return buildHTMLLayers(page.html, {
      pageName: htmlImportPageName(page.title),
      baseURL: page.url,
      viewport,
      matchIcon: store ? importIconMatcher(store, signal) : undefined,
      signal
    })
  }
}
