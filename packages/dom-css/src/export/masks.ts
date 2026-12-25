import type { SceneGraph, SceneNode } from '@open-pencil/scene-graph'
import { isVisibleMask, maskRuns } from '@open-pencil/scene-graph/masks'
import type { Rect } from '@open-pencil/scene-graph/primitives'

import type { DesignNode, DesignStyleDeclaration } from '../types'
import { dataURLToCSS } from './css'
import type { HasBackdrop } from './shadows'

/** What masks draw, as an image over the box of the layer they mask: `area` is in its pixels. */
export interface MaskImage {
  url: string
  area: Rect
}

/**
 * Draws `masks` as the one image `layer`, a sibling they mask, takes as its CSS mask, from the
 * engine's own SVG export, which dom-css cannot depend on. Masks that draw nothing give an empty
 * image, since what they mask is then hidden.
 */
export type MaskImageRenderer = (
  graph: SceneGraph,
  masks: readonly SceneNode[],
  layer: SceneNode
) => MaskImage

/** How masks act on one layer of a container: it is one, or the ones that mask it. */
export type MaskRole = 'mask' | readonly SceneNode[] | undefined

/**
 * The part each of a container's children plays in its masks, by layer ID, in the order they are
 * painted: a mask masks what is painted over it, not what follows it in the document.
 */
export function maskRoles(painted: readonly SceneNode[]): ReadonlyMap<string, MaskRole> {
  const roles = new Map<string, MaskRole>()
  for (const { start, maskedStart, end } of maskRuns(painted, isVisibleMask)) {
    const masks = painted.slice(start, maskedStart)
    for (const mask of masks) roles.set(mask.id, 'mask')
    for (const masked of painted.slice(maskedStart, end)) roles.set(masked.id, masks)
  }
  return roles
}

/** Whether a mask takes room in its parent's auto layout, which it must keep though undrawn. */
function takesRoom(mask: SceneNode, parent: SceneNode | undefined): boolean {
  return (
    parent !== undefined && parent.layoutMode !== 'NONE' && mask.layoutPositioning !== 'ABSOLUTE'
  )
}

const px = (value: number) => `${value}px`

function maskStyle({ url, area }: MaskImage): DesignStyleDeclaration {
  return {
    'mask-image': dataURLToCSS(url),
    'mask-position': `${px(area.x)} ${px(area.y)}`,
    'mask-size': `${px(area.width)} ${px(area.height)}`,
    'mask-repeat': 'no-repeat',
    'mask-origin': 'border-box',
    // The mask holds the layer's shadows and overflow too, not only its box.
    'mask-clip': 'no-clip'
  }
}

/**
 * `projected`, a layer its siblings mask, with their mask. Each masked layer takes the mask itself
 * rather than all sharing a wrapper, which would take them out of their parent's auto layout and
 * change their layer paths.
 */
function withMask(projected: DesignNode, mask: MaskImage): DesignNode {
  if (projected.type === 'text') return projected
  return { ...projected, inlineStyle: { ...projected.inlineStyle, ...maskStyle(mask) } }
}

/** `projected`, a mask in an auto layout, holding its room without being drawn. */
function undrawn(projected: DesignNode): DesignNode {
  if (projected.type === 'text') return projected
  return { ...projected, inlineStyle: { ...projected.inlineStyle, visibility: 'hidden' } }
}

/** A masked layer blends only with what its mask holds, as a masked group does on the canvas. */
const noBackdrop: HasBackdrop = () => false

/** What `project` makes of a layer over its backdrop, as its part in its siblings' masks leaves it. */
export function inMasks(
  context: { graph: SceneGraph; maskImage: MaskImageRenderer | undefined },
  layer: SceneNode,
  role: MaskRole,
  parent: SceneNode | undefined,
  backdrop: HasBackdrop,
  project: (backdrop: HasBackdrop) => DesignNode | null
): DesignNode | null {
  if (role === undefined || !context.maskImage) return project(backdrop)
  if (role === 'mask' && !takesRoom(layer, parent)) return null
  const projected = project(noBackdrop)
  if (!projected) return null
  if (role === 'mask') return undrawn(projected)
  return withMask(projected, context.maskImage(context.graph, role, layer))
}
