import type { SceneGraph } from '../graph'
import { hasLayerOverride } from './addressing'

/**
 * True when a node field is protected from instance synchronization: recorded by the instance
 * that holds the layer's overrides, its outermost one.
 */
export function hasInstanceOverride(graph: SceneGraph, nodeId: string, field: string): boolean {
  const node = graph.nodes.get(nodeId)
  return !!node && hasLayerOverride(graph, node, field)
}
