import type { ColorProfile, SceneGraph, SceneNode } from '@open-pencil/scene-graph'
import type { VisualBounds } from '@open-pencil/scene-graph/geometry'
import { drawnPlace, holdsPlanes, isAffine } from '@open-pencil/scene-graph/transform3d'

import type { SkiaRenderer } from '#core/canvas'
import { findPageId } from '#core/io/subgraph'
import { withTextInkMeasurer } from '#core/text/ink'

import { exportBounds, rasterSize, renderNodesToImage } from './render'

/** Pixels to a unit of the page in the picture of a layer a vector format cannot draw. */
const PICTURE_SCALE = 2

/** A layer as it is drawn on the page, by itself, as a PNG, and where on the page that is. */
export interface LayerPicture {
  data: Uint8Array<ArrayBuffer>
  bounds: VisualBounds
}

/**
 * Whether SVG and Skia's PDF cannot draw a layer as vectors: one seen in perspective, or one whose
 * layers cover one another by depth.
 */
export function needsPicture(graph: SceneGraph, node: SceneNode): boolean {
  return holdsPlanes(graph, node) || !isAffine(drawnPlace(graph, node).matrix)
}

/** Draws a layer as PNG export does: by itself, in the perspective of what holds it. */
export function layerPicture(
  renderer: SkiaRenderer,
  graph: SceneGraph,
  node: SceneNode,
  colorSpace: ColorProfile
): LayerPicture | null {
  const pageId = findPageId(graph, node.id)
  if (!pageId) return null
  return withTextInkMeasurer(
    (text) => renderer.measureTextInk(text),
    () => {
      const bounds = exportBounds(graph, [node.id])
      const options = { format: 'PNG', scale: PICTURE_SCALE, colorSpace } as const
      const data = renderNodesToImage(renderer.ck, renderer, graph, pageId, [node.id], options)
      if (!bounds || !data) return null
      // The picture is whole pixels, so it reaches a little past what it was made for.
      const { width, height } = rasterSize(bounds, PICTURE_SCALE)
      const maxX = bounds.minX + width / PICTURE_SCALE
      const maxY = bounds.minY + height / PICTURE_SCALE
      return { data, bounds: { ...bounds, maxX, maxY } }
    }
  )
}
