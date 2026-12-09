import type { SceneGraph } from './graph'
import { FITTED_CONTAINER_TYPES } from './node-defaults'
import type { Rect } from './primitives'
import type { ConstraintType, SceneNode } from './types'

type ConstraintGraph = Pick<SceneGraph, 'getNode' | 'closest'>

/** Containers whose children keep their place by their own constraints when they resize. */
export const CONSTRAINT_PARENT_TYPES: ReadonlySet<SceneNode['type']> = new Set<SceneNode['type']>([
  'FRAME',
  'COMPONENT',
  'COMPONENT_SET',
  'INSTANCE',
  'SLIDE'
])

/**
 * The frame, component, or instance whose resize moves `node` by its constraints: its parent, or,
 * for a layer in groups and booleans, the frame around the outermost of them, as in Figma (live,
 * #1835). Null when nothing places it by constraints: on a page or in a section, or in an auto
 * layout flow.
 */
export function constraintFrame(graph: ConstraintGraph, node: SceneNode): SceneNode | null {
  let layer = node
  const parent = node.parentId
    ? graph.closest(node.parentId, (ancestor) => {
        if (!FITTED_CONTAINER_TYPES.has(ancestor.type)) return true
        layer = ancestor
        return false
      })
    : undefined
  if (!parent || !CONSTRAINT_PARENT_TYPES.has(parent.type)) return null
  if (parent.layoutMode !== 'NONE' && layer.layoutPositioning !== 'ABSOLUTE') return null
  return parent
}

/** Whether `node` has constraints the Design panel offers and the canvas shows. */
export function isConstraintEligible(graph: ConstraintGraph, node: SceneNode): boolean {
  return constraintFrame(graph, node) !== null
}

/**
 * The layers whose constraints `node` stands for. A group or boolean has none of its own: it shows
 * and sets those of the layers in it, through nested groups and booleans, as in Figma.
 */
export function constraintLayers(graph: ConstraintGraph, node: SceneNode): SceneNode[] {
  if (!FITTED_CONTAINER_TYPES.has(node.type)) return [node]
  return node.childIds.flatMap((id) => {
    const child = graph.getNode(id)
    return child ? constraintLayers(graph, child) : []
  })
}

/** The constraint the layers share on one axis, or null when they differ or there are none. */
export function sharedConstraint(
  layers: readonly SceneNode[],
  key: 'horizontalConstraint' | 'verticalConstraint'
): ConstraintType | null {
  const first = layers.at(0)?.[key]
  if (first === undefined) return null
  return layers.every((layer) => layer[key] === first) ? first : null
}

/** Where a layer sits along one axis, and its size there. */
export interface AxisPlacement {
  position: number
  size: number
}

/** The axis at `size`, keeping the edge or centre its constraint pins where it was placed. */
export function resizedInPlace(
  placed: AxisPlacement,
  size: number,
  constraint: ConstraintType
): AxisPlacement {
  if (constraint === 'MAX') return { position: placed.position + placed.size - size, size }
  if (constraint === 'CENTER') return { position: placed.position + (placed.size - size) / 2, size }
  return { position: placed.position, size }
}

/** Keep a placed box's constrained edges or center when its content determines its size. */
export function resizedChildRect(
  placed: Rect,
  size: Pick<Rect, 'width' | 'height'>,
  horizontal: ConstraintType,
  vertical: ConstraintType
): Rect {
  const x = resizedInPlace({ position: placed.x, size: placed.width }, size.width, horizontal)
  const y = resizedInPlace({ position: placed.y, size: placed.height }, size.height, vertical)
  return { x: x.position, y: y.position, width: x.size, height: y.size }
}
