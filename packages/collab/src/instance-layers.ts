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
 * room: copies are renamed after their paths, which sends them as new layers, and instances whose
 * overrides move to their paths are written again. Every peer that converts the same layers names
 * them alike. It is no part of an edit in progress here, such as an agent's, which would undo it.
 */
export function migrateRoomInstanceLayers(graph: SceneGraph): void {
  graph.runOutsideEdits(() => {
    const before = new Map(
      [...graph.getAllNodes()].flatMap((node) =>
        node.type === 'INSTANCE' ? [[node, overridesOf(node)] as const] : []
      )
    )
    migrateInstanceLayers(graph)
    // The migration rewrites override states in place, which no graph event reports.
    for (const [node, overrides] of before) {
      if (graph.getNode(node.id) !== node || overridesOf(node) === overrides) continue
      graph.updateNode(node.id, {
        instanceOverrides: cloneInstanceOverrideState(node.instanceOverrides)
      })
    }
  })
}
