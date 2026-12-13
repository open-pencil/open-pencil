import type { SceneGraph } from '@open-pencil/scene-graph'

import type { SkiaRenderer } from '#core/canvas'
import { findPageId } from '#core/io/subgraph'

import { renderNodeToLottie, type LottieExportOptions, type LottieExportResult } from './export'

export interface LottieDocumentOptions extends LottieExportOptions {
  /** The host's renderer, such as the editor's; without one, the process's headless renderer. */
  renderer?: SkiaRenderer | null
}

/**
 * A layer as a Lottie animation, its page's fonts loaded and laid out first, as text is written
 * as outlines. Null when the layer is gone.
 */
export async function exportLottieDocument(
  graph: SceneGraph,
  nodeId: string,
  { renderer: hostRenderer, ...options }: LottieDocumentOptions = {}
): Promise<LottieExportResult | null> {
  const pageId = findPageId(graph, nodeId)
  if (!pageId) return null
  const draw = async (renderer: SkiaRenderer) => {
    await renderer.prepareForExport(graph, pageId, [nodeId])
    return renderNodeToLottie(renderer, graph, nodeId, options)
  }
  if (hostRenderer) return draw(hostRenderer)
  const { withHeadlessExport } = await import('#core/io/formats/raster/headless')
  return withHeadlessExport(draw)
}
