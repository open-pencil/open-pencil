import type { FigmaAPI } from '#core/figma-api'
import { graphOf } from '#core/figma-api/graph'
import { storeImage } from '#core/figma-api/images'
import type { FigmaNodeProxy } from '#core/figma-api/proxy'
import { prepareSlotInsertion } from '#core/figma-api/slots'
import { exportBounds } from '#core/io/formats/raster'
import { imageTarget } from '#core/tools/image-target'
import { boundedRasterScale } from '#core/tools/vector/export'

import { ratioOf, type ImageAspectRatio } from './aspect'

/** A reference's longest edge, which keeps five of them small enough to send. */
const REFERENCE_EDGE = 768
/** The longest edge of the copy the model sees. */
const PREVIEW_EDGE = 1280

/**
 * The layer as a PNG whose longest edge stays within `maxEdge`: null where the host cannot
 * export or the layer draws nothing. The scale follows what the export covers, the layer's
 * render bounds, read as it is exported: what a layer draws can lie outside its box, as an
 * unclipped frame's children, and a target may have been resized while its picture generated.
 */
async function exportWithin(
  figma: FigmaAPI,
  id: string,
  maxEdge: number
): Promise<Uint8Array | null> {
  if (!figma.exportImage) return null
  const bounds = exportBounds(graphOf(figma), [id])
  if (!bounds) return null
  const scale = boundedRasterScale(bounds.maxX - bounds.minX, bounds.maxY - bounds.minY, 1, maxEdge)
  return scale > 0 ? figma.exportImage([id], { format: 'PNG', scale }) : null
}

/**
 * The layer as the PNG the backend takes as a reference. Throws for a layer that is missing,
 * that draws nothing, or that the host cannot export.
 */
export async function exportReference(figma: FigmaAPI, id: string): Promise<Uint8Array> {
  const node = figma.getNodeById(id)
  if (!node) throw new Error(`Reference "${id}" not found`)
  const data = await exportWithin(figma, id, REFERENCE_EDGE)
  if (!data || data.length === 0) {
    throw new Error(`"${node.name}" could not be exported as a reference`)
  }
  return data
}

/** The layer the model is shown afterwards: the placed layer, at the preview's edge. */
export async function modelPreview(figma: FigmaAPI, id: string): Promise<Uint8Array | null> {
  try {
    const data = await exportWithin(figma, id, PREVIEW_EDGE)
    return data && data.length > 0 ? data : null
  } catch {
    // A host that cannot export leaves the model the picture itself.
    return null
  }
}

/** Where a target was on its page when the call began, in case it goes while generating. */
export interface TargetPosition {
  x: number
  y: number
  width: number
  height: number
  pageId: string
}

/** The target's box in page coordinates, and the page it was on. */
export function targetPosition(node: FigmaNodeProxy): TargetPosition {
  const [x, y] = [node.absoluteTransform[0][2], node.absoluteTransform[1][2]]
  let page = node
  while (page.parent && page.parent.type !== 'DOCUMENT') page = page.parent
  return { x, y, width: node.width, height: node.height, pageId: page.id }
}

function imageFill(figma: FigmaAPI, data: Uint8Array) {
  return { type: 'IMAGE', imageHash: storeImage(graphOf(figma), data), scaleMode: 'FILL' } as const
}

/** A layer the call left the picture on. */
export interface PlacedLayer {
  id: string
  name: string
  /** `fill` replaced a layer's fills; `new` added a rectangle. */
  placement: 'fill' | 'new'
}

/**
 * The page a new layer goes to when its parent cannot take it: the page the call started on
 * while it still exists, else the document's first.
 */
function fallbackPage(figma: FigmaAPI): FigmaNodeProxy | null {
  const started = figma.getNodeById(figma.currentPageId)
  if (started) return started
  return figma.root.children[0] ?? null
}

/**
 * A rectangle named `name`, sized and placed as asked, filled with the picture. A parent
 * that cannot take it, such as one removed while the picture generated, leaves it on a page
 * that still exists: the picture was paid for.
 */
export function createImageLayer(
  figma: FigmaAPI,
  data: Uint8Array,
  size: { width: number; height: number },
  placement: { parentId?: string; x?: number; y?: number; name?: string }
): PlacedLayer {
  const node = figma.createRectangle()
  node.resize(size.width, size.height)
  node.name = placement.name ?? 'Image'
  node.fills = [imageFill(figma, data)]
  // `createRectangle` names the page the call started on, which may have been removed meanwhile.
  const parent =
    (placement.parentId ? figma.getNodeById(placement.parentId) : null) ?? fallbackPage(figma)
  if (parent) {
    try {
      prepareSlotInsertion(graphOf(figma), parent.id, 'generate_image_with_chatgpt')
      parent.appendChild(node)
    } catch (error) {
      console.warn('generate_image_with_chatgpt: could not add the layer to its parent', error)
    }
  }
  node.x = placement.x ?? 0
  node.y = placement.y ?? 0
  return { id: node.id, name: node.name, placement: 'new' }
}

/**
 * Fills the target when it is still there and can take a picture; otherwise puts a rectangle
 * where it was on its page, so a picture that was paid for still lands.
 */
export function placeGeneratedImage(
  figma: FigmaAPI,
  data: Uint8Array,
  target: TargetPosition & { id: string }
): PlacedLayer {
  const node = figma.getNodeById(target.id)
  const current = imageTarget(figma, target.id)
  if (!('failed' in current)) {
    current.node.fills = [imageFill(figma, data)]
    return { id: current.node.id, name: current.node.name, placement: 'fill' }
  }
  const created = createImageLayer(figma, data, target, {
    parentId: target.pageId,
    x: target.x,
    y: target.y,
    name: node?.name ?? 'Image'
  })
  return { ...created, placement: 'new' }
}

/**
 * A new layer's size: what the call asked for, with a side it left out following the ratio,
 * and the picture's own size when it asked for neither.
 */
export function layerSize(
  picture: { width: number; height: number },
  ratio: ImageAspectRatio,
  width?: number,
  height?: number
): { width: number; height: number } {
  const value = ratioOf(ratio)
  if (width !== undefined && height !== undefined) return { width, height }
  if (width !== undefined) return { width, height: Math.round(width / value) }
  if (height !== undefined) return { width: Math.round(height * value), height }
  return picture
}
