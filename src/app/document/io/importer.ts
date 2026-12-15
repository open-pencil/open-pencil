import type { IconMatcher } from '@open-pencil/core/icons/match'
import type { DesignViewport } from '@open-pencil/dom-css'
import type { SceneGraph } from '@open-pencil/scene-graph'
import { untilAborted } from '@open-pencil/std/timing'

import { countedFetch, pageFetch } from '@/app/document/io/url/fetch'
import { appliesFontTracking, genericFontFamily } from '@/app/editor/fonts'
import type { EditorPreparationUpdate } from '@/app/editor/preparation/types'

/**
 * The HTML importer: dom-css's browser runtime, which lays HTML out as a browser would, and Core's
 * builder of layers from what it laid out. It loads with the first HTML import, paste of web
 * content, or code preview, since most sessions never import HTML.
 */
export async function loadHTMLImporter() {
  const [layers, browser] = await Promise.all([
    import('@open-pencil/core/io/formats/html/layers'),
    import('@open-pencil/dom-css/browser')
  ])
  return {
    HTML_IMPORT_VIEWPORT: layers.HTML_IMPORT_VIEWPORT,
    loadPageFontFaces: layers.loadPageFontFaces,
    sceneGraphFromStyledHTML: layers.sceneGraphFromStyledHTML,
    browserHTMLHasBoxes: browser.browserHTMLHasBoxes,
    browserHTMLToDesignDocument: browser.browserHTMLToDesignDocument,
    browserTailwindHTMLToDesignDocument: browser.browserTailwindHTMLToDesignDocument
  }
}

export interface HTMLLayersOptions {
  /** What the document is called, which names its page and a web page's window frame. */
  pageName: string
  cssText?: string
  /** The web address the page came from, which its stylesheets and images resolve against. */
  baseURL?: string
  /** The window the page is laid out in; a laptop's when not given. */
  viewport?: DesignViewport
  /** Names the icons the page's inline SVG draws. */
  matchIcon?: IconMatcher
  signal?: AbortSignal
  /** Told each phase the build reaches, and how many of a web page's files have loaded. */
  update?: (update: EditorPreparationUpdate) => void
}

/**
 * Lays HTML out as a browser would and builds its layers, as opening an HTML file does. A web
 * page, one with a `baseURL`, brings its stylesheets, pictures, and fonts from where it lives,
 * and its layers go in a frame the size of its window that keeps its address (`readWebPage`);
 * a file's HTML, often a snippet, stays loose layers.
 */
export async function buildHTMLLayers(
  html: string,
  options: HTMLLayersOptions
): Promise<SceneGraph> {
  const { pageName, baseURL, signal, update, matchIcon } = options
  // Cancelling stops the wait even where the work itself takes no signal.
  const until = <T>(work: Promise<T>) => (signal ? untilAborted(work, signal) : work)
  const {
    HTML_IMPORT_VIEWPORT,
    loadPageFontFaces,
    sceneGraphFromStyledHTML,
    browserHTMLToDesignDocument
  } = await until(loadHTMLImporter())
  const viewport = options.viewport ?? HTML_IMPORT_VIEWPORT
  const webPage = baseURL !== undefined
  // A web page counts the files it loads as it lays out: its stylesheets, pictures, and fonts.
  const phase = webPage ? 'loading-files' : 'styling'
  update?.({ phase, detail: pageName })
  let counting = true
  const fetch = countedFetch(pageFetch(baseURL), (completed, total) => {
    if (counting) update?.({ phase, detail: pageName, completed, total, unit: 'files' })
  })
  // Laid out as a browser would, so layers land where the page put its elements.
  const styled = await browserHTMLToDesignDocument(html, {
    cssText: options.cssText,
    signal,
    compute: { layout: true, viewport },
    // A page brings its stylesheets and pictures from where it lives; a local file, those it
    // links by full address.
    baseURL,
    importLinkedStylesheets: true,
    fetch
  })
  signal?.throwIfAborted()
  // The page's own fonts, icon fonts among them, before its text is set in them.
  const pageFamilies = await loadPageFontFaces(styled, fetch, signal)
  signal?.throwIfAborted()
  counting = false
  update?.({ phase: 'layout', detail: pageName })
  return until(
    sceneGraphFromStyledHTML(styled, {
      pageName,
      pageFamilies,
      genericFamily: genericFontFamily,
      fontTracking: appliesFontTracking,
      pageWindow: webPage ? viewport : undefined,
      pageURL: baseURL,
      // Asked only when the page draws SVG it does not name, which the index may be loading for.
      matchIcon:
        matchIcon &&
        ((svgs) => {
          update?.({ phase: 'naming-icons', detail: pageName })
          return matchIcon(svgs)
        })
    })
  )
}
