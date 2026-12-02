import type { LayoutMode, SceneNode } from '@open-pencil/scene-graph'
import { getAxisAlignedBoundsInParent } from '@open-pencil/scene-graph/coordinate'
import type { Rect } from '@open-pencil/scene-graph/primitives'
import { maxOf, minOf } from '@open-pencil/std/arrays'

import { wrapParentId } from '#core/editor/structure/container-wrap'
import type { EditorContext } from '#core/editor/types'
import { computeLayout } from '#core/layout'

/** The place and size of each layer and everything inside it, which the new layout can change. */
function captureGeometry(ctx: EditorContext, nodes: SceneNode[]): Map<string, Rect> {
  const geometry = new Map<string, Rect>()
  const visit = (node: SceneNode) => {
    geometry.set(node.id, { x: node.x, y: node.y, width: node.width, height: node.height })
    for (const child of ctx.graph.getChildren(node.id)) visit(child)
  }
  for (const node of nodes) visit(node)
  return geometry
}

type Axis = { start: 'x' | 'y'; size: 'width' | 'height' }
const ROW: Axis = { start: 'x', size: 'width' }
const COLUMN: Axis = { start: 'y', size: 'height' }

const centre = (box: Rect, axis: Axis) => box[axis.start] + box[axis.size] / 2

/**
 * Layers in Figma's order along the axis: by their centres on it, then on the other axis, so the
 * order of the selection never matters.
 */
function alongAxis<T>(items: T[], axis: Axis, box: (item: T) => Rect): T[] {
  const cross = axis === ROW ? COLUMN : ROW
  return items.toSorted(
    (a, b) =>
      centre(box(a), axis) - centre(box(b), axis) || centre(box(a), cross) - centre(box(b), cross)
  )
}

/** The smallest gap between neighbours along the axis; negative when they overlap on it. */
function smallestGap(boxes: Rect[], axis: Axis): number {
  const sorted = alongAxis(boxes, axis, (box) => box)
  return minOf(
    sorted
      .slice(1)
      .map((box, i) => box[axis.start] - (sorted[i][axis.start] + sorted[i][axis.size]))
  )
}

/**
 * Figma lays the layers out in a row when they are further apart across than down, comparing the
 * smallest gap between neighbours on each axis, and in a column otherwise.
 */
function inferDirection(boxes: Rect[]): LayoutMode {
  if (boxes.length < 2) return 'VERTICAL'
  return smallestGap(boxes, ROW) > smallestGap(boxes, COLUMN) ? 'HORIZONTAL' : 'VERTICAL'
}

/**
 * Wrap sibling layers in a new auto layout frame; returns the frame, or null if they are not
 * siblings. The frame takes the slot of the topmost selected layer, as Figma places a new group,
 * and undo puts every layer back in its old slot, place, and size.
 */
export function wrapInAutoLayout(ctx: EditorContext, selectedNodes: SceneNode[]): string | null {
  const wrapParent = wrapParentId(ctx, selectedNodes)
  const parent = wrapParent ? ctx.graph.getNode(wrapParent) : undefined
  if (!parent) return null
  const parentId = parent.id

  const prevSelection = new Set(ctx.state.selectedIds)
  const order = [...parent.childIds]
  const geometry = captureGeometry(ctx, selectedNodes)
  const bounds = getAxisAlignedBoundsInParent(selectedNodes, parentId, ctx.graph)
  const boxes = selectedNodes.map((node) => ({
    id: node.id,
    box: getAxisAlignedBoundsInParent([node], parentId, ctx.graph)
  }))
  const direction = inferDirection(boxes.map((entry) => entry.box))
  const frameFields: Partial<SceneNode> = {
    name: 'Frame',
    x: bounds.x,
    y: bounds.y,
    width: bounds.width,
    height: bounds.height,
    layoutMode: direction,
    primaryAxisSizing: 'HUG',
    counterAxisSizing: 'HUG',
    primaryAxisAlign: 'MIN',
    counterAxisAlign: 'MIN',
    fills: []
  }
  const sortedIds = alongAxis(boxes, direction === 'HORIZONTAL' ? ROW : COLUMN, (e) => e.box).map(
    (entry) => entry.id
  )
  // Just above the topmost selected layer, before the selected layers move into the frame.
  const slot = maxOf(selectedNodes.map((n) => order.indexOf(n.id))) + 1

  function wrap(frameId?: string): string {
    const frame = ctx.graph.createNode('FRAME', parentId, {
      ...frameFields,
      ...(frameId ? { id: frameId } : {})
    })
    ctx.graph.insertChildAt(frame.id, parentId, slot)
    for (const id of sortedIds) ctx.graph.reparentNode(id, frame.id)
    computeLayout(ctx.graph, frame.id)
    ctx.runLayoutForNode(frame.id)
    ctx.setSelectedIds(new Set([frame.id]))
    return frame.id
  }

  const frameId = wrap()
  ctx.undo.push({
    label: 'Wrap in auto layout',
    forward: () => {
      wrap(frameId)
    },
    inverse: () => {
      for (const id of sortedIds) ctx.graph.reparentNode(id, parentId)
      ctx.graph.deleteNode(frameId)
      order.forEach((id, index) => ctx.graph.insertChildAt(id, parentId, index))
      for (const [id, rect] of geometry) ctx.graph.updateNode(id, rect)
      ctx.runLayoutForParents([parentId])
      ctx.setSelectedIds(prevSelection)
    }
  })
  return frameId
}
