import { omitBy } from 'es-toolkit/object'
import { isEmptyObject } from 'es-toolkit/predicate'

import type { SceneGraph } from './graph'
import type { SceneNode } from './types'

/**
 * Writes only what differs from the layer and returns it: a plan places every layer, most of them
 * where they already are.
 */
export function writeChanged(
  graph: SceneGraph,
  id: string,
  change: Partial<SceneNode>
): Partial<SceneNode> {
  const node = graph.getNode(id)
  if (!node) return {}
  const changed = omitBy(change, (value, key) => node[key] === value)
  if (!isEmptyObject(changed)) graph.updateNode(id, changed)
  return changed
}
