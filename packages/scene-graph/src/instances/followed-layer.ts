import type { SceneGraph } from '../graph'
import type { SceneNode } from '../types'
import { copyLayerId, parseInstanceLayerId } from './layer-ids'

/**
 * The layer `layer` means by `named`, a layer its connector end or interaction names. One inside
 * an instance keeps its component's references, so it means the copy of that layer in the
 * innermost instance around it that shows one, and the layer itself when that is outside the
 * component.
 */
export function followedLayerId(
  graph: SceneGraph,
  layer: Pick<SceneNode, 'id'>,
  named: string
): string {
  const address = parseInstanceLayerId(layer.id)
  if (!address) return named
  for (let depth = address.path.length - 1; depth >= 0; depth--) {
    const scope = { owner: address.owner, prefix: address.path.slice(0, depth) }
    const copy = copyLayerId(graph, scope, { id: named })
    if (graph.getNode(copy)) return copy
  }
  return named
}
