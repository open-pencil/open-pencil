import type { SceneGraph, SceneNode } from '@open-pencil/scene-graph'
import { instanceLayerLineage } from '@open-pencil/scene-graph/instances'
import { expectDefined } from '@open-pencil/test-support/assert'

function layers(graph: SceneGraph, id: string): SceneNode[] {
  const found: SceneNode[] = []
  const queue = [...graph.getChildren(id)]
  for (const node of queue) {
    found.push(node)
    for (const child of graph.getChildren(node.id)) queue.push(child)
  }
  return found
}

/** The copy in an instance made, through copies of copies, from the pen.dev layer `sourceId`. */
export function copyOf(graph: SceneGraph, instanceId: string, sourceId: string): SceneNode {
  const madeFrom = (node: SceneNode): boolean =>
    instanceLayerLineage(graph, node).some((source) => source.id === sourceId)
  return expectDefined(layers(graph, instanceId).find(madeFrom), `${sourceId} in ${instanceId}`)
}
