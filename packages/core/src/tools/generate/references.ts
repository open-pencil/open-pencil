import { imageSize } from '@open-pencil/scene-graph/images'

import type { FigmaAPI } from '#core/figma-api'
import { graphOf } from '#core/figma-api/graph'
import { flushPendingLayout } from '#core/figma-api/pending-layout'
import { exportBounds } from '#core/io/formats/raster'
import { boundedRasterScale } from '#core/tools/vector/export'

/** A reference's longest edge, which keeps a full set of them small enough to send. */
const REFERENCE_EDGE = 768

/**
 * The layer as a PNG reference whose longest edge stays within `REFERENCE_EDGE`, scaled by its
 * render bounds, since what a layer draws can lie outside its box. Throws for a layer that is
 * missing, draws nothing, or that the host cannot export.
 */
export async function exportReference(figma: FigmaAPI, id: string): Promise<Uint8Array> {
  const node = figma.getNodeById(id)
  if (!node) throw new Error(`Reference "${id}" not found`)
  if (!figma.exportImage) throw new Error(`"${node.name}" could not be exported as a reference`)
  // The export lays the page's pending edits out before it draws, so they count for its size too.
  flushPendingLayout(graphOf(figma))
  const bounds = exportBounds(graphOf(figma), [id])
  const scale = bounds
    ? boundedRasterScale(bounds.maxX - bounds.minX, bounds.maxY - bounds.minY, 1, REFERENCE_EDGE)
    : 0
  let data = scale > 0 ? await figma.exportImage([id], { format: 'PNG', scale }) : null
  // The export loads the layer's fonts and lays the page out again, which can grow the layer past
  // the size its scale was set for. The picture says by how much, and the layer is drawn once more
  // to fit; nothing changes in between, so the second export draws the same layer.
  const size = data ? imageSize(data) : null
  const longestEdge = size ? Math.max(size.width, size.height) : 0
  if (size && longestEdge > REFERENCE_EDGE) {
    data = await figma.exportImage([id], {
      format: 'PNG',
      scale: (scale * REFERENCE_EDGE) / longestEdge
    })
  }
  if (!data || data.length === 0) {
    throw new Error(`"${node.name}" could not be exported as a reference`)
  }
  return data
}
