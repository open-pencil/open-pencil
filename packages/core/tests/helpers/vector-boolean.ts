import type { SkiaRenderer } from '@open-pencil/core/canvas'
import type { SceneGraph, SceneNode, VectorNetwork } from '@open-pencil/scene-graph'

import { booleanResultBounds } from '#core/canvas/boolean'

export function boxNetwork(width: number, height: number): VectorNetwork {
  const corners = [
    { x: 0, y: 0 },
    { x: width, y: 0 },
    { x: width, y: height },
    { x: 0, y: height }
  ]
  return {
    vertices: corners,
    segments: corners.map((_, index) => ({
      start: index,
      end: (index + 1) % corners.length,
      tangentStart: { x: 0, y: 0 },
      tangentEnd: { x: 0, y: 0 }
    })),
    regions: [{ windingRule: 'NONZERO', loops: [[0, 1, 2, 3]] }]
  }
}

/**
 * A 40x40 vector at 20,20 that stretches across its frame, less a 40x40 vector pinned left over its
 * right half: the result is 20 wide, and 100 once the frame is 60 wider. Measured once, so the
 * renderer keeps both operands' paths at their first size.
 */
export function measuredVectorSubtraction(
  graph: SceneGraph,
  renderer: SkiaRenderer,
  parentId: string
): SceneNode {
  const boolean = graph.createNode('BOOLEAN_OPERATION', parentId, {
    x: 20,
    y: 20,
    width: 20,
    height: 40,
    booleanOperation: 'SUBTRACT'
  })
  graph.createNode('VECTOR', boolean.id, {
    width: 40,
    height: 40,
    vectorNetwork: boxNetwork(40, 40),
    horizontalConstraint: 'STRETCH'
  })
  graph.createNode('VECTOR', boolean.id, {
    x: 20,
    width: 40,
    height: 40,
    vectorNetwork: boxNetwork(40, 40)
  })
  booleanResultBounds(renderer, graph)(boolean)
  return boolean
}
