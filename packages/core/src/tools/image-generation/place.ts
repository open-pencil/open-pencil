import { slotScope } from '@open-pencil/scene-graph/slots'

import type { FigmaAPI } from '#core/figma-api'
import { graphOf } from '#core/figma-api/graph'
import { storeImage } from '#core/figma-api/images'
import type { FigmaNodeProxy } from '#core/figma-api/proxy'
import { prepareSlotInsertion } from '#core/figma-api/slots'
import { imageTarget } from '#core/tools/image-target'
import { boundedRasterScale } from '#core/tools/vector/export'

/** The proportions a new layer can take; the backend draws each as a recognisable shape. */
export const IMAGE_ASPECT_RATIOS = ['1:1', '3:2', '2:3', '4:3', '3:4', '16:9', '9:16'] as const
export type ImageAspectRatio = (typeof IMAGE_ASPECT_RATIOS)[number]

const RATIO: Record<ImageAspectRatio, number> = {
  '1:1': 1,
  '3:2': 3 / 2,
  '2:3': 2 / 3,
  '4:3': 4 / 3,
  '3:4': 3 / 4,
  '16:9': 16 / 9,
  '9:16': 9 / 16
}

/** A reference's longest edge, which keeps five of them small enough to send. */
const REFERENCE_EDGE = 768
/** The longest edge of the copy the model sees. */
const PREVIEW_EDGE = 1280

/**
 * The ratio nearest to a layer's proportions. Distances are compared as logarithms, so a
 * layer twice as wide as tall is as far from 1:1 as one twice as tall as wide.
 */
export function nearestAspectRatio(width: number, height: number): ImageAspectRatio {
  const log = Math.log(width / height)
  return IMAGE_ASPECT_RATIOS.reduce((best, ratio) =>
    Math.abs(Math.log(RATIO[ratio]) - log) < Math.abs(Math.log(RATIO[best]) - log) ? ratio : best
  )
}

/** The line that ends a prompt; the backend reads the picture's proportions from it. */
export function aspectRatioLine(ratio: ImageAspectRatio): string {
  const value = RATIO[ratio]
  let shape = 'portrait (vertical)'
  if (value === 1) shape = 'square'
  else if (value > 1) shape = 'landscape (horizontal)'
  return `Aspect ratio: ${ratio}, ${shape} canvas.`
}

/**
 * The layer as the PNG the backend takes as a reference. Throws for a layer that is missing
 * or that the host cannot export.
 */
export async function exportReference(figma: FigmaAPI, id: string): Promise<Uint8Array> {
  const node = figma.getNodeById(id)
  if (!node) throw new Error(`Reference "${id}" not found`)
  const scale = boundedRasterScale(node.width, node.height, 1, REFERENCE_EDGE)
  const data = figma.exportImage
    ? await figma.exportImage([id], { format: 'PNG', scale })
    : undefined
  if (!data || data.length === 0) {
    throw new Error(`"${node.name}" could not be exported as a reference`)
  }
  return data
}

/** The layer the model is shown afterwards: the placed layer, at the preview's edge. */
export async function modelPreview(
  figma: FigmaAPI,
  id: string,
  size: { width: number; height: number }
): Promise<Uint8Array | null> {
  if (!figma.exportImage) return null
  try {
    const data = await figma.exportImage([id], {
      format: 'PNG',
      scale: boundedRasterScale(size.width, size.height, 1, PREVIEW_EDGE)
    })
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

const LOCKED_PARENT = 'New parent is an instance or is inside of an instance'

/**
 * Why a new layer cannot go under `parentId`, or null when it can. Read alone, so a refused
 * parent costs no request and changes nothing.
 */
export function parentProblem(figma: FigmaAPI, parentId: string): string | null {
  const parent = figma.getNodeById(parentId)
  if (!parent) return `Parent "${parentId}" not found`
  return slotScope(graphOf(figma), parent.id).kind === 'locked' ? LOCKED_PARENT : null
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
 * A rectangle named `name`, sized and placed as asked, filled with the picture. A parent
 * that cannot take it, such as one removed while the picture generated, leaves it on the page:
 * the picture was paid for.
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
  const parent = placement.parentId ? figma.getNodeById(placement.parentId) : null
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
    parentId: figma.getNodeById(target.pageId) ? target.pageId : undefined,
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
  if (width !== undefined && height !== undefined) return { width, height }
  if (width !== undefined) return { width, height: Math.round(width / RATIO[ratio]) }
  if (height !== undefined) return { width: Math.round(height * RATIO[ratio]), height }
  return picture
}
