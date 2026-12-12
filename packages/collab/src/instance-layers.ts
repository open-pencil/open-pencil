// Rooms whose layers were shared before copies inside instances were named by their paths.
import type { SceneGraph, SceneNode } from '@open-pencil/scene-graph'
import { isLegacyInstanceLayer, migrateInstanceLayers } from '@open-pencil/scene-graph/instances'
import {
  cloneInstanceOverrideState,
  serializeInstanceOverrideState
} from '@open-pencil/scene-graph/instances/overrides'

/** Whether any of `nodeIds`, just applied from the room, is in the shape older rooms shared. */
export function hasLegacyInstanceLayers(graph: SceneGraph, nodeIds: Iterable<string>): boolean {
  for (const id of nodeIds) {
    const node = graph.getNode(id)
    if (node && isLegacyInstanceLayer(graph, node)) return true
  }
  return false
}

const overridesOf = (node: SceneNode) =>
  JSON.stringify(serializeInstanceOverrideState(node.instanceOverrides))

/**
 * Brings the graph's layers to the current model as an edit of this peer's, which reaches the
 * room: copies are renamed after their paths, which sends them as new layers; instances whose
 * overrides move to their paths, or that still held them in the earlier shape, are written again;
 * and layers that copy nothing stop linking to a component layer. Every peer that converts the
 * same layers names them alike. It is no part of an edit in progress here, such as an agent's,
 * which would undo it.
 */
export function migrateRoomInstanceLayers(graph: SceneGraph): void {
  graph.runOutsideEdits(() => {
    const instances = new Map<SceneNode, { overrides: string; legacy: boolean }>()
    const linked = new Set<SceneNode>()
    for (const node of graph.getAllNodes()) {
      if (node.type === 'INSTANCE')
        instances.set(node, {
          overrides: overridesOf(node),
          legacy: isLegacyInstanceLayer(graph, node)
        })
      else if (node.componentId) linked.add(node)
    }
    migrateInstanceLayers(graph)
    // The migration rewrites layers in place, which no graph event reports.
    for (const [node, { overrides, legacy }] of instances) {
      if (graph.getNode(node.id) !== node || (!legacy && overridesOf(node) === overrides)) continue
      graph.updateNode(node.id, {
        instanceOverrides: cloneInstanceOverrideState(node.instanceOverrides)
      })
    }
    for (const node of linked)
      if (graph.getNode(node.id) === node && !node.componentId)
        graph.updateNode(node.id, { componentId: null })
  })
}
