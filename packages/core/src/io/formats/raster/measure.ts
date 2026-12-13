import type { SceneGraph } from '@open-pencil/scene-graph'
import { installBooleanMeasurer } from '@open-pencil/scene-graph/group-bounds'

import { measureBooleanResult, type SkiaRenderer } from '#core/canvas'
import { installTextMeasurer, layOutPreparedText } from '#core/layout'
import type { DocumentFontStatus } from '#core/text/font/status'
import { installTextInkMeasurer } from '#core/text/ink'
import { prepareGraphFonts } from '#core/text/prepare'

import { headlessRenderer } from './headless'

let textMeasurer: Promise<SkiaRenderer> | null = null
/** Text laid out before its fonts were prepared, which `measureDocumentText` lays out again. */
const unmeasuredText = new Set<string>()

/**
 * Measure text with CanvasKit and the fonts it loads, as the app does, instead of the estimate
 * that knows neither line breaks nor wrapping. Text whose fonts are not prepared yet keeps the
 * size it has, and `measureDocumentText` lays it out again once they are, as the editor does.
 * Resolves to the renderer that measures, which also measures geometry for the Figma API.
 */
export function measureTextHeadlessly(): Promise<SkiaRenderer> {
  textMeasurer ??= (async () => {
    const renderer = await headlessRenderer()
    installTextMeasurer((node, maxWidth) => {
      const size = renderer.measureTextNode(node, maxWidth)
      // Text measured in a stand-in for a face not loaded yet is measured again in it too.
      if (
        size
          ? renderer.nodeFontReadiness(node) === 'substituted'
          : node.type === 'TEXT' && node.text
      )
        unmeasuredText.add(node.id)
      return size
    })
    // Bounds take a text by its ink, as the app's do, for exports and absoluteRenderBounds.
    installTextInkMeasurer((node) => renderer.measureTextInk(node))
    // Group fits size booleans to their results, as the app's do.
    installBooleanMeasurer((graph, node) => measureBooleanResult(renderer, graph, node))
    return renderer
  })().catch((error: unknown) => {
    textMeasurer = null
    throw error
  })
  return textMeasurer
}

/**
 * Loads the fonts of the text on `pageIds`, by default every page, then lays out again the text
 * of `graph` that `measureTextHeadlessly` measured before its fonts, which kept the size it had,
 * as the editor does once fonts arrive: a weight or family the measurer does not start with is
 * otherwise measured in a stand-in, and the layer comes out taller or wider than the app draws
 * it. Returns which of those fonts could not be loaded.
 */
export async function measureDocumentText(
  graph: SceneGraph,
  pageIds: readonly string[] = graph.getPages(true).map((page) => page.id)
): Promise<DocumentFontStatus> {
  const renderer = await measureTextHeadlessly()
  const status = await prepareGraphFonts(graph, pageIds)
  renderer.syncFontGeneration()
  const texts = [...unmeasuredText].filter((id) => graph.getNode(id))
  for (const id of texts) unmeasuredText.delete(id)
  graph.applyDerivedLayoutDuring(() => layOutPreparedText(graph, texts))
  return status
}
