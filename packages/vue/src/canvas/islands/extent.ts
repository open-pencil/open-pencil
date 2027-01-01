import { absoluteRenderBounds } from '@open-pencil/core/geometry'
import type { SceneGraph } from '@open-pencil/scene-graph'
import {
  intersectVisualBounds,
  rectToVisualBounds,
  unionVisualBounds,
  type VisualBounds
} from '@open-pencil/scene-graph/geometry'

/** Where an island reaches on the page: its layer's box and what is drawn outside it. */
export function islandExtent(graph: SceneGraph, rootId: string): VisualBounds | null {
  const layer = graph.getNode(rootId)
  if (!layer) return null
  const box = rectToVisualBounds(graph.getAbsoluteBounds(rootId))
  return unionVisualBounds(box, absoluteRenderBounds(graph, layer))
}

export const reaches = (extent: VisualBounds | null, area: VisualBounds) =>
  extent !== null && intersectVisualBounds(extent, area) !== null
