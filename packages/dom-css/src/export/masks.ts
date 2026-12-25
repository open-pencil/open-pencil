import type { SceneGraph, SceneNode } from '@open-pencil/scene-graph'
import { isVisibleMask, maskRuns } from '@open-pencil/scene-graph/masks'
import type { Rect } from '@open-pencil/scene-graph/primitives'

import type { DesignNode, DesignStyleDeclaration } from '../types'
import { dataURLToCSS } from './css'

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

/** The part each of a container's children plays in its masks, by index. */
export function maskRoles(children: readonly SceneNode[]): MaskRole[] {
  const roles = children.map((): MaskRole => undefined)
  for (const { start, maskedStart, end } of maskRuns(children, isVisibleMask)) {
    const masks = children.slice(start, maskedStart)
    roles.fill('mask', start, maskedStart)
    roles.fill(masks, maskedStart, end)
  }
  return roles
}

/** Whether a mask takes room in its parent's auto layout, which it must keep though undrawn. */
export function takesRoom(mask: SceneNode, parent: SceneNode): boolean {
  return parent.layoutMode !== 'NONE' && mask.layoutPositioning !== 'ABSOLUTE'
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
export function withMask(projected: DesignNode, mask: MaskImage): DesignNode {
  if (projected.type === 'text') return projected
  return { ...projected, inlineStyle: { ...projected.inlineStyle, ...maskStyle(mask) } }
}

/** `projected`, a mask in an auto layout, holding its room without being drawn. */
export function undrawn(projected: DesignNode): DesignNode {
  if (projected.type === 'text') return projected
  return { ...projected, inlineStyle: { ...projected.inlineStyle, visibility: 'hidden' } }
}
