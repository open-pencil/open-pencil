import type { SceneGraph } from '@open-pencil/scene-graph'
import { installBooleanMeasurer } from '@open-pencil/scene-graph/group-bounds'

import { measureBooleanResult, type SkiaRenderer } from '#core/canvas'
import { installTextMeasurer, layOutPreparedText } from '#core/layout'
import { textMeasuredGraph } from '#core/layout/text/measurement'
import type { DocumentFontStatus } from '#core/text/font/status'
import { installTextInkMeasurer } from '#core/text/ink'
import { prepareGraphFonts } from '#core/text/prepare'

import { headlessRenderer } from './headless'

/** The renderer that measures, with what takes its measurers out again. */
interface HeadlessMeasurers {
  renderer: SkiaRenderer
  uninstall: () => void
}

let textMeasurer: Promise<HeadlessMeasurers> | null = null
/**
 * The ids of text laid out before its fonts were prepared, which `measureDocumentText` lays out
 * again, kept with the document they belong to: documents may share ids, the measurer is handed
 * copies of layers, and a document let go takes its ids with it.
 */
const unmeasuredText = new WeakMap<SceneGraph, Set<string>>()

/** Keeps `id` for the document whose text is being measured; Core lays text out within one. */
function keepUnmeasured(id: string): void {
  const graph = textMeasuredGraph()
  if (!graph) return
  let ids = unmeasuredText.get(graph)
  if (!ids) unmeasuredText.set(graph, (ids = new Set()))
  ids.add(id)
}

/**
 * Measure text with CanvasKit and the fonts it loads, as the app does, instead of the estimate
 * that knows neither line breaks nor wrapping. Text whose fonts are not prepared yet keeps the
 * size it has, and `measureDocumentText` lays it out again once they are, as the editor does.
 * Resolves to the renderer that measures, which also measures geometry for the Figma API.
 */
export async function measureTextHeadlessly(): Promise<SkiaRenderer> {
  textMeasurer ??= (async () => {
    const renderer = await headlessRenderer()
    const uninstalls = [
      installTextMeasurer((node, maxWidth) => {
        const size = renderer.measureTextNode(node, maxWidth)
        // Text measured in a stand-in for a face not loaded yet is measured again in it too.
        if (
          size
            ? renderer.nodeFontReadiness(node) === 'substituted'
            : node.type === 'TEXT' && node.text
        )
          keepUnmeasured(node.id)
        return size
      }),
      // Bounds take a text by its ink, as the app's do, for exports and absoluteRenderBounds.
      installTextInkMeasurer((node) => renderer.measureTextInk(node)),
      // Group fits size booleans to their results, as the app's do.
      installBooleanMeasurer((graph, node) => measureBooleanResult(renderer, graph, node))
    ]
    return { renderer, uninstall: () => uninstalls.forEach((uninstall) => uninstall()) }
  })().catch((error: unknown) => {
    textMeasurer = null
    throw error
  })
  return (await textMeasurer).renderer
}

/**
 * Takes out the measurers `measureTextHeadlessly` installed, so text is estimated again as before
 * it, and the next call installs them anew.
 */
export async function stopMeasuringTextHeadlessly(): Promise<void> {
  const measurers = textMeasurer
  textMeasurer = null
  ;(await measurers?.catch(() => null))?.uninstall()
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
  const texts = [...(unmeasuredText.get(graph) ?? [])].filter((id) => graph.getNode(id))
  unmeasuredText.delete(graph)
  graph.applyDerivedLayoutDuring(() => layOutPreparedText(graph, texts))
  return status
}
