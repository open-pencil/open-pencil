import type { SceneGraph, SceneNode } from '@open-pencil/scene-graph'
import {
  enforcedAspectRatio,
  heldHugAxes,
  keepsOwnAxes,
  layoutSizing,
  layoutSizingInParent
} from '@open-pencil/scene-graph/layout'

import type { DesignStyleDeclaration } from '../types'
import type { FieldCSS } from './paint-style'
import { constraintSizes, placement, ratioFollower, shareCSS, sharedAlong } from './position'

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
  if (sized('width') || countsOwnWidth(graph, node, parent))
    style.width = css('width', px(node.width))
  if (sized('height')) style.height = css('height', px(node.height))
  // A relative size is its share whatever else sizes the axis: `%` of the parent, or `vw` and
  // `vh`, the top-level frame being the page's viewport. Preview sizes a share of the viewport
  // in pixels, as the editor's window is not the design's viewport.
  for (const axis of ['width', 'height'] as const) {
    const relative = axis === 'width' ? node.relativeWidth : node.relativeHeight
    const shared = sharedAlong(node, axis, preview)
    if (shared) style[axis] = shareCSS(node, parent, shared, axis, preview, css)
    else if (relative) style[axis] = px(node[axis])
  }
  const ratio = follower && enforcedAspectRatio(node)
  if (ratio) style['aspect-ratio'] = `${Number(ratio.toFixed(6))}`
}

/** Whether a layer's size along an axis is its own alone, which neither content nor parent changes. */
export function fixesSize(
  graph: SceneGraph,
  node: SceneNode,
  axis: 'width' | 'height',
  preview: boolean
): boolean {
  const parent = node.parentId ? graph.getNode(node.parentId) : undefined
  if (layoutSizingInParent(parent, node, axis === 'width' ? 'HORIZONTAL' : 'VERTICAL') !== 'FIXED')
    return false
  if (sharedAlong(node, axis, preview) || ratioFollower(node, parent) === axis) return false
  const placed = placement(node, parent)
  return !(placed && constraintSizes(node, placed.parent, axis, preview))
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
  if (sizing !== 'FILL' || !parent || !keepsOwnAxes(node)) return false
  if (parent.layoutMode === 'GRID') return true
  const mainAxis = parent.layoutMode === 'HORIZONTAL' ? 'width' : 'height'
  return axis !== mainAxis
}

/**
 * Whether a layer that fills across a hugging column counts toward the hug at its own width, as
 * auto layout counts one of a fixed size. CSS would count its content, which may run past it, as a
 * row of cards that scrolls does. Its width is then what the column hugs, and a minimum of the
 * whole column, which counts for nothing while the column is measured, still fills it.
 */
function countsOwnWidth(
  graph: SceneGraph,
  node: SceneNode,
  parent: SceneNode | undefined
): boolean {
  if (parent?.layoutMode !== 'VERTICAL') return false
  // A column that itself fills takes its width from its own parent, whatever it holds.
  if (layoutSizing(graph, parent, 'HORIZONTAL') !== 'HUG') return false
  if (node.type === 'TEXT' || node.maxWidth !== null || node.relativeWidth !== null) return false
  return node.width > 0 && !hugs(node, 'width') && stretches(node, parent, 'width')
}

const FILLED = '100%'

/** A minimum width without its parent's whole width, which `addSizeConstraints` writes to fill it. */
export function withoutFill(minWidth: string | undefined): string | undefined {
  if (minWidth === FILLED) return undefined
  const filled = `max(${FILLED}, `
  return minWidth?.startsWith(filled) ? minWidth.slice(filled.length, -1) : minWidth
}

export function addSizeConstraints(
  style: DesignStyleDeclaration,
  graph: SceneGraph,
  node: SceneNode,
  parent: SceneNode | undefined,
  css: FieldCSS
): void {
  const minWidth = node.minWidth === null ? null : css('minWidth', px(node.minWidth))
  if (countsOwnWidth(graph, node, parent))
    style['min-width'] = minWidth === null ? FILLED : `max(${FILLED}, ${minWidth})`
  else if (minWidth !== null) style['min-width'] = minWidth
  if (node.maxWidth !== null) style['max-width'] = css('maxWidth', px(node.maxWidth))
  if (node.minHeight !== null) style['min-height'] = css('minHeight', px(node.minHeight))
  if (node.maxHeight !== null) style['max-height'] = css('maxHeight', px(node.maxHeight))
}
