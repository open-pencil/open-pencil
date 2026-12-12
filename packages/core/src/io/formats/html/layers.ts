import { partition } from 'es-toolkit'

import type { DesignDocument, DesignViewport } from '@open-pencil/dom-css'
import {
  applyCSSTransforms,
  applyStacking,
  bindThemeVariables,
  designDocumentToLayers,
  placeBackgroundPictures,
  placeLayersFromLayout,
  type HTMLTheme,
  type LayerSources
} from '@open-pencil/dom-css/scene-graph'
import type { SceneGraph, SceneNode } from '@open-pencil/scene-graph'
import { WHITE } from '@open-pencil/scene-graph/constants'
import { getWorldMatrix } from '@open-pencil/scene-graph/coordinate'
import { parseCSSColor } from '@open-pencil/scene-graph/css'
import type { Color } from '@open-pencil/scene-graph/primitives'
import { withWebPage } from '@open-pencil/scene-graph/web-page'
import { maxOf } from '@open-pencil/std/arrays'

import { setPageBackgrounds } from '#core/figma-api/page-backgrounds'
import { subtreeRenderBounds } from '#core/geometry/render-bounds'
import type { IconMatcher } from '#core/icons/match'
import { svgPictureSize } from '#core/io/formats/svg/metadata'
import { layoutAuthoredNodes } from '#core/layout'
import { prepareGraphFonts } from '#core/text/prepare'

import { resolvePageFontFamilies, type GenericFontFamily, type PageFontFamilies } from './fonts'
import { drawBackgroundArtwork, drawInlineSVGs } from './svg'
import { applyFontTracking } from './tracking'

/**
 * Placing from captured boxes only fixes sizes, spaces a stack once, or turns auto layout off,
 * so it settles; each pass can expose mismatches the previous layout hid, deeper in the tree.
 * The saved sites HTML import is measured on settle within seven.
 */
const MAX_PLACEMENT_PASSES = 8

/**
 * The layers a styled DOM describes, with the sizes and positions its layout implies, laid out
 * once their text's fonts are prepared. Styling belongs to whoever has a CSS runtime, such as a
 * browser or the HTML engine; building and laying out the layers happens here for every
 * caller. When the runtime recorded where it laid each element out, auto layout is kept only
 * where it reproduces those boxes, and the rest is placed at them. Transforms turn and move
 * the laid-out layers last, as CSS applies them. `matchIcon` names the icons inline SVG draws
 * without the page naming them. Safe to bundle for the browser.
 */
export async function sceneGraphFromStyledHTML(
  styled: DesignDocument,
  options: {
    pageName?: string
    matchIcon?: IconMatcher
    /** The families the page's own `@font-face` rules loaded, as `loadPageFontFaces` returns them. */
    pageFamilies?: PageFontFamilies
    /**
     * The families the platform draws CSS generic families in, from a host whose engine sees the
     * system's fonts; without it, they are the importer's own (`CSS_GENERIC_FONT_FAMILIES`).
     */
    genericFamily?: GenericFontFamily
    /**
     * Whether the engine that laid the page out spaced text by its font's `trak` table, as WebKit
     * on macOS does through CoreText; the layers then take that spacing (`applyFontTracking`).
     */
    fontTracking?: boolean
    /**
     * The browser window a page opened as a document was laid out in. Its layers then go in one
     * frame as wide as the window and as tall as the page, which shows what the window would and
     * clips the rest, such as a drawer or menu placed off-screen. Without it, as for pasted HTML,
     * the layers stay on the canvas as they are.
     */
    pageWindow?: DesignViewport
    /**
     * The address a page opened from the web was read from, which its window frame keeps with
     * the window as the web page it shows (`readWebPage`).
     */
    pageURL?: string
    /** Imports the page's custom properties as variables, and binds the layers that use them. */
    theme?: HTMLTheme
    /**
     * Makes components of the layers the page marks, as `createMarkedComponents` does. Passed in
     * because only `readHTMLDocument` makes them, which keeps their code out of the editor.
     */
    createComponents?: (graph: SceneGraph, sources: LayerSources, page: DesignDocument) => void
  } = {}
): Promise<SceneGraph> {
  // Text is set in the first family of its `font-family` list there is a font for, the page's own
  // first, as a browser sets it, rather than naming one the editor cannot draw, such as
  // `Helvetica Neue` on a system without it. Families the HTML engine already resolved name a
  // single font that loads.
  await resolvePageFontFamilies(styled, options.pageFamilies, options.genericFamily)
  const layers = designDocumentToLayers(styled, { pageName: options.pageName })
  const { graph, boxes, transforms, svgs, sources, stackings, backgroundPictures } = layers
  // The page shows what a browser paints behind the page: its own background, or white.
  const background = parseCSSColor(styled.background) ?? WHITE
  for (const page of graph.getPages()) {
    setPageBackgrounds(graph, page, [
      { type: 'SOLID', color: { ...background, a: 1 }, opacity: background.a, visible: true }
    ])
  }
  const pageIds = graph.getPages().map((page) => page.id)
  await prepareGraphFonts(graph, pageIds)
  if (options.fontTracking) applyFontTracking(graph, pageIds)
  layoutAuthoredNodes(graph, pageIds)
  for (let pass = 0; boxes.size > 0 && pass < MAX_PLACEMENT_PASSES; pass++) {
    if (placeLayersFromLayout(graph, boxes) === 0) break
    layoutAuthoredNodes(graph, pageIds)
  }
  // Once laid out, so each takes its layer's final size.
  // Masks go after stacking, which would move children out from above them; a mask over a
  // stacking context then sits under its background, which sits under its negative layers.
  const [masks, pictures] = partition(
    backgroundPictures,
    (picture) => picture.image.kind === 'mask'
  )
  const artwork = placeBackgroundPictures(graph, pictures, svgPictureSize)
  await drawBackgroundArtwork(graph, artwork)
  applyStacking(graph, stackings)
  placeBackgroundPictures(graph, masks, svgPictureSize)
  const tinted = await drawInlineSVGs(graph, svgs, styled, options.matchIcon)
  const bindLayer = options.theme && bindThemeVariables(graph, options.theme, sources, svgs, tinted)
  applyCSSTransforms(graph, transforms)
  if (options.createComponents) {
    options.createComponents(graph, sources, styled)
    // Components hold some layers in frames of their own, such as a group's items, which take
    // their size from what they hold, and hide some, such as a closed accordion item's content.
    layoutAuthoredNodes(graph, pageIds)
  }
  if (options.pageWindow) {
    for (const page of graph.getPages()) {
      const frame = frameAsWindow(graph, page, options.pageWindow, background)
      if (frame && options.pageURL) {
        const { width, height } = options.pageWindow
        frame.pluginData = withWebPage(frame, { url: options.pageURL, viewport: { width, height } })
      }
      // The window shows the page's background, which a theme may change.
      if (frame && bindLayer && styled.canvas) bindLayer(frame, styled.canvas)
    }
  }
  return graph
}

/**
 * Moves a page's top-level layers into a frame named after the page, as wide as the window and as
 * tall as the page, showing its background and clipping what the window would not show.
 */
function frameAsWindow(
  graph: SceneGraph,
  page: SceneNode,
  pageWindow: DesignViewport,
  background: Color
): SceneNode | null {
  const layers = graph.getChildren(page.id)
  if (layers.length === 0) return null
  // Down to what the page draws, a box's children overflowing it included, as the page scrolls to.
  const bottom = maxOf(
    layers.map(
      (layer) =>
        subtreeRenderBounds(graph, layer, getWorldMatrix(layer, graph), { reach: 'drawn' })?.maxY ??
        layer.y + layer.height
    )
  )
  const frame = graph.createNode('FRAME', page.id, {
    name: page.name,
    x: 0,
    y: 0,
    width: pageWindow.width,
    height: Math.max(pageWindow.height, bottom),
    clipsContent: true,
    fills: [{ type: 'SOLID', color: { ...background, a: 1 }, opacity: background.a, visible: true }]
  })
  for (const layer of layers) graph.reparentNode(layer.id, frame.id)
  return frame
}

export type { GenericFontFamily } from './fonts'
export { loadPageFontFaces } from './page-fonts'
export { HTML_IMPORT_VIEWPORT } from './viewport'
