import type { FigmaAPI } from '#core/figma-api'
import { graphOf } from '#core/figma-api/graph'
import { flushPendingLayout } from '#core/figma-api/pending-layout'
import { exportBounds } from '#core/io/formats/raster'
import { boundedRasterScale } from '#core/tools/vector/export'

/** A reference's longest edge, which keeps a full set of them small enough to send. */
const REFERENCE_EDGE = 768

/**
 * The layer as a PNG reference whose longest edge is about `REFERENCE_EDGE`, scaled by its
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
  const data = scale > 0 ? await figma.exportImage([id], { format: 'PNG', scale }) : null
  if (!data || data.length === 0) {
    throw new Error(`"${node.name}" could not be exported as a reference`)
  }
  return data
}
