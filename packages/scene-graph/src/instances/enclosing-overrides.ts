import type { SceneGraph } from '../graph'
import { hasInstanceOverride as hasNodeInstanceOverride } from './overrides'

/**
 * True when a node field is protected from instance synchronization: recorded by the nearest
 * instance above it, or by an outer one, as a swap keeps a template's override on the copy.
 */
export function hasInstanceOverride(graph: SceneGraph, nodeId: string, field: string): boolean {
  return (
    graph.closest(
      nodeId,
      (owner) =>
        owner.type === 'INSTANCE' &&
        hasNodeInstanceOverride(owner.instanceOverrides, owner.id, nodeId, field)
    ) !== undefined
  )
}
