import { geometryBlobBounds } from '../geometry'
import type { SceneGraph } from '../graph'
import type { SceneNode } from '../types'

function hasFiniteSavedFill(node: SceneNode): boolean {
  const box = geometryBlobBounds(node.fillGeometry)
  return box !== null && [box.x, box.y, box.width, box.height].every(Number.isFinite)
}

/**
 * Whether `node` is a boolean with no operands and so no box: Figma keeps one whose operands are
 * all removed as a layer of no size, and neither a group's box nor an auto layout flow counts it.
 * One read from a file with a finite saved fill and a size to match still has its box.
 */
export function isEmptyBoolean(node: SceneNode): boolean {
  return (
    node.type === 'BOOLEAN_OPERATION' &&
    node.childIds.length === 0 &&
    !((node.width > 0 || node.height > 0) && hasFiniteSavedFill(node))
  )
}

/** Whether auto layout places `child` in its flow: shown, not placed absolutely, and not an empty boolean. */
export function inLayoutFlow(child: SceneNode): boolean {
  return child.visible && child.layoutPositioning !== 'ABSOLUTE' && !isEmptyBoolean(child)
}

/** The children an auto layout frame places in its flow, in order. */
export function flowChildren(graph: SceneGraph, frame: SceneNode): SceneNode[] {
  const children: SceneNode[] = []
  for (const id of frame.childIds) {
    const child = graph.getNode(id)
    if (child && inLayoutFlow(child)) children.push(child)
  }
  return children
}
