import type { WebPageImporter } from '@open-pencil/core/tools'

import { getActiveEditorStoreOrNull } from '@/app/editor/active-store'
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
 * links and built as layers in a frame that keeps its address. Its icons are named as the active
 * editor names those of an imported page. Loads the importer only when a page is imported.
 */
export const appWebPageImporter: WebPageImporter = {
  async import({ url, viewport }) {
    const [{ fetchWebAddress }, { webPageSource }, { buildHTMLLayers }, naming, icons] =
      await Promise.all([
        import('./open'),
        import('./source'),
        import('@/app/document/io/importer'),
        import('@open-pencil/core/io/formats/html/naming'),
        import('@/app/editor/icons/provider')
      ])
    const remote = await fetchWebAddress(new URL(url))
    if (remote.kind !== 'html') throw new Error(`It holds ${NOT_A_PAGE[remote.kind]}.`)
    const page = await webPageSource({
      url: remote.url,
      title: remote.title,
      viewport,
      render: IS_TAURI,
      rendersOnly: remote.rendersOnly,
      html: async () => new TextDecoder().decode(remote.bytes)
    })
    const store = getActiveEditorStoreOrNull()
    return buildHTMLLayers(page.html, {
      pageName: naming.htmlImportPageName(page.title),
      baseURL: page.url,
      viewport,
      matchIcon: store ? icons.importIconMatcher(store) : undefined
    })
  }
}
