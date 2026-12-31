import type { SceneGraph } from '../graph'
import { followedLayerId } from '../instances/followed-layer'
import type { SceneNode } from '../types'
import { mapInteractionReferences } from './references'
import type { Interaction } from './types'

/**
 * A layer's interactions going to the layers they mean where it sits (`followedLayerId`), for a
 * copy in an instance, or one that becomes a layer of its own.
 */
export function resolvedInteractions(
  graph: SceneGraph,
  layer: Pick<SceneNode, 'id' | 'interactions'>
): Interaction[] {
  return mapInteractionReferences(layer.interactions, {
    target: (id) => followedLayerId(graph, layer, id)
  })
}
