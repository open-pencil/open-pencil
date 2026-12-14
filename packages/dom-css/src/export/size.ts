import type { SceneGraph, SceneNode } from '@open-pencil/scene-graph'
import {
  enforcedAspectRatio,
  heldHugAxes,
  layoutSizingInParent
} from '@open-pencil/scene-graph/layout'

import type { DesignStyleDeclaration } from '../types'
import type { FieldCSS } from './paint-style'
import { constraintSizes, placement, shareCSS, sharedAlong } from './position'

const px = (value: number) => `${value}px`

/** Whether a layer sizes itself to its content along an axis, so CSS should too. */
export function hugs(node: SceneNode, axis: 'width' | 'height'): boolean {
  if (node.type === 'TEXT')
    return (
      node.textAutoResize === 'WIDTH_AND_HEIGHT' ||
      (axis === 'height' && node.textAutoResize === 'HEIGHT')
    )
  if (node.layoutMode !== 'HORIZONTAL' && node.layoutMode !== 'VERTICAL') return false
  const primary = (node.layoutMode === 'HORIZONTAL') === (axis === 'width')
  return (primary ? node.primaryAxisSizing : node.counterAxisSizing) === 'HUG'
}

/**
 * A layer's size: fixed on the axes the design fixes, and left to the content where the layer
 * hugs it (an auto layout frame set to Hug, or auto-sizing text), so the page grows with it.
 */
export function addSize(
  style: DesignStyleDeclaration,
  graph: SceneGraph,
  node: SceneNode,
  parent: SceneNode | undefined,
  css: FieldCSS,
  preview: boolean
): void {
  const placed = placement(node, parent)
  // A frame with nothing to hug keeps its size, as on the canvas.
  const held = heldHugAxes(graph, node)
  const follower = ratioFollower(node, parent)
  const sized = (axis: 'width' | 'height') =>
    axis !== follower &&
    node[axis] > 0 &&
    (!hugs(node, axis) || held.includes(axis)) &&
    !stretches(node, parent, axis) &&
    !(placed && constraintSizes(node, placed.parent, axis, preview))
  if (sized('width')) style.width = css('width', px(node.width))
  if (sized('height')) style.height = css('height', px(node.height))
  // A relative size is its share whatever else sizes the axis: `%` of the parent, or `vw` and
  // `vh`, the top-level frame being the page's viewport. Preview sizes a share of the viewport
  // in pixels, as the editor's window is not the design's viewport.
  for (const axis of ['width', 'height'] as const) {
    const relative = axis === 'width' ? node.relativeWidth : node.relativeHeight
    const shared = sharedAlong(node, axis, preview)
    if (shared) style[axis] = shareCSS(node, parent, shared, axis, preview)
    else if (relative) style[axis] = px(node[axis])
  }
  const ratio = follower && enforcedAspectRatio(node)
  if (ratio) style['aspect-ratio'] = `${Number(ratio.toFixed(6))}`
}

/**
 * The side a locked ratio sizes: a layer's one relative side drives it, as layout keeps it
 * (`layout/node.ts` in Core), and the fixed side follows. A layer relative on both sides keeps
 * them apart, and one hugging or filling its other side keeps that sizing.
 */
function ratioFollower(node: SceneNode, parent: SceneNode | undefined): 'width' | 'height' | null {
  if (Boolean(node.relativeWidth) === Boolean(node.relativeHeight)) return null
  if (!parent || enforcedAspectRatio(node) === null) return null
  const along = node.relativeWidth ? 'VERTICAL' : 'HORIZONTAL'
  if (layoutSizingInParent(parent, node, along) !== 'FIXED') return null
  return node.relativeWidth ? 'height' : 'width'
}

/**
 * Whether a layer fills an axis by stretching, which a fixed CSS size would prevent: across a
 * flex parent, or either axis of a grid cell. Along a flex parent, fill is `flex-grow`, and the
 * size stays as its basis.
 */
export function stretches(
  node: SceneNode,
  parent: SceneNode | undefined,
  axis: 'width' | 'height'
): boolean {
  const sizing = layoutSizingInParent(parent, node, axis === 'width' ? 'HORIZONTAL' : 'VERTICAL')
  if (sizing !== 'FILL' || !parent) return false
  if (parent.layoutMode === 'GRID') return true
  const mainAxis = parent.layoutMode === 'HORIZONTAL' ? 'width' : 'height'
  return axis !== mainAxis
}

export function addSizeConstraints(
  style: DesignStyleDeclaration,
  node: SceneNode,
  css: FieldCSS
): void {
  if (node.minWidth !== null) style['min-width'] = css('minWidth', px(node.minWidth))
  if (node.maxWidth !== null) style['max-width'] = css('maxWidth', px(node.maxWidth))
  if (node.minHeight !== null) style['min-height'] = css('minHeight', px(node.minHeight))
  if (node.maxHeight !== null) style['max-height'] = css('maxHeight', px(node.maxHeight))
}
