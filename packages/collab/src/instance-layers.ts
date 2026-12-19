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

/** What the migration may change on a layer in place, which no graph event reports. */
interface Written {
  overrides: string | undefined
  /** Overrides kept in the earlier shape, which the room holds until they are written again. */
  legacy: boolean
  componentId: string | null
}

/**
 * Brings the graph's layers to the current model as an edit of this peer's, which reaches the
 * room: copies are renamed after their paths, which sends them as new layers, and layers the
 * migration changes in place, such as instances whose overrides move to their paths or ones that
 * lose a link to a component layer, are written again. Every peer that converts the same layers
 * names them alike. It is no part of an edit in progress here, such as an agent's, which would
 * undo it.
 */
export function migrateRoomInstanceLayers(graph: SceneGraph): void {
  graph.runOutsideEdits(() => {
    const before = new Map<SceneNode, Written>()
    for (const node of graph.getAllNodes()) {
      const instance = node.type === 'INSTANCE'
      const state = node.instanceOverrides
      const legacy = state.legacyCopies !== undefined || Reflect.has(state, 'descendants')
      if (instance || legacy || node.componentId)
        before.set(node, {
          overrides: instance || legacy ? overridesOf(node) : undefined,
          legacy,
          componentId: node.componentId
        })
    }
    migrateInstanceLayers(graph)
    for (const [node, was] of before) {
      if (graph.getNode(node.id) !== node) continue
      const changes: Partial<SceneNode> = {}
      // Overrides the migration could not convert yet, such as those of an instance whose
      // component's page has not loaded, wait for a later conversion: the room keeps them only
      // until the instance is written.
      const waiting = node.type === 'INSTANCE' && isLegacyInstanceLayer(graph, node)
      const rewritten = was.legacy || overridesOf(node) !== was.overrides
      if (was.overrides !== undefined && !waiting && rewritten)
        changes.instanceOverrides = cloneInstanceOverrideState(node.instanceOverrides)
      if (node.componentId !== was.componentId) changes.componentId = node.componentId
      if (Object.keys(changes).length > 0) graph.updateNode(node.id, changes)
    }
  })
}
