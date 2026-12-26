import type { SceneGraph, SceneNode } from '@open-pencil/scene-graph'
import { instanceLayerSource, isInstanceLayerId } from '@open-pencil/scene-graph/instances'
import { isOwnedSlotContent } from '@open-pencil/scene-graph/slots'

/** Whether a copy inside an instance goes with its next sync, as the layer it copies is gone. */
export function isOutdatedCopy(graph: SceneGraph, node: SceneNode): boolean {
  if (!isInstanceLayerId(node.id) || isOwnedSlotContent(graph, node)) {
    return false
  }
  const source = instanceLayerSource(graph, node)
  return !source || isOutdatedCopy(graph, source)
}
