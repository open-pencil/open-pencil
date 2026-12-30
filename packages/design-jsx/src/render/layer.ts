import type { NodeType, SceneGraph, SceneNode } from '@open-pencil/scene-graph'
import { canHoldMainComponents, isComponentOrSet } from '@open-pencil/scene-graph/instances'

export function createElementLayer(
  graph: SceneGraph,
  type: NodeType,
  parentId: string,
  overrides: Partial<SceneNode>
): SceneNode {
  if (isComponentOrSet({ type }) && !canHoldMainComponents(graph, parentId)) {
    throw new Error(
      'An instance cannot hold a main component: render the component on the page, then an ' +
        '<Instance> of it in the slot'
    )
  }
  return graph.createNode(type, parentId, overrides)
}
