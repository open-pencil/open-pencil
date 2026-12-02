import type { SceneGraph } from '../graph'
import { overrideTarget } from './addressing'
import { hasInstanceOverride as hasOverrideAt } from './overrides'

/**
 * True when a node field is protected from instance synchronization: recorded by the instance
 * that holds the layer's overrides, its outermost one.
 */
export function hasInstanceOverride(graph: SceneGraph, nodeId: string, field: string): boolean {
  const node = graph.nodes.get(nodeId)
  const target = node && overrideTarget(graph, node)
  return !!target && hasOverrideAt(target.owner.instanceOverrides, target.path, field)
}
