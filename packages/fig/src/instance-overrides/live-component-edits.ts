import type { SceneGraph, SceneNode } from '@open-pencil/scene-graph'
import {
  followedPluginData,
  INSTANCE_SYNC_FIELDS,
  instanceLayerLineage,
  isSwappedCopy,
  overriddenFields,
  overrideTarget
} from '@open-pencil/scene-graph/instances'
import { instanceOverridesAt } from '@open-pencil/scene-graph/instances/overrides'

import type { MaterializedInstance } from './materialize-instance'

/**
 * The layers `target` takes its values from, nearest first: the component layers a copy derives
 * from, then the component an instance shows: its own, which a swap may have changed from the
 * one the layers it copies show.
 */
export function syncSourceLayers(graph: SceneGraph, target: SceneNode): SceneNode[] {
  const lineage = instanceLayerLineage(graph, target)
  const instance = [target, ...lineage].find((node) => node.type === 'INSTANCE')
  const component = instance?.componentId ? graph.getNode(instance.componentId) : undefined
  return component && !lineage.includes(component) ? [...lineage, component] : lineage
}

/** The plugin data a new copy takes from a layer edited since the file was read, as a sync gives it. */
function editedPluginData(graph: SceneGraph, copy: SceneNode): SceneNode['pluginData'] | undefined {
  const lineage = instanceLayerLineage(graph, copy)
  const address = overrideTarget(graph, copy)
  if (!address || lineage.length === 0 || isSwappedCopy(graph, copy)) return undefined
  if (!lineage.some(({ source }) => source.editedFields.includes('pluginData'))) return undefined
  const recorded = instanceOverridesAt(address.owner.instanceOverrides, address.path)
  return followedPluginData(copy, lineage[0], recorded)
}

/** Apply live component edits to new occurrences, never repaint or resync existing pages. */
export function reconcileLiveComponentEdits(
  graph: SceneGraph,
  materialized: MaterializedInstance
): void {
  graph.preserveSourceMetadataDuring(() => {
    for (const target of materialized.nodes.values()) {
      const protectedFields = overriddenFields(graph, target)
      const updates: Partial<SceneNode> = {}
      // The farthest source first, so the nearest layer's edits win.
      for (const source of syncSourceLayers(graph, target).toReversed()) {
        for (const field of INSTANCE_SYNC_FIELDS) {
          if (!source.source.editedFields.includes(field) || protectedFields.has(field)) continue
          Object.assign(updates, { [field]: structuredClone(source[field]) })
        }
      }
      const pluginData = editedPluginData(graph, target)
      if (pluginData) updates.pluginData = pluginData
      if (Object.keys(updates).length) graph.updateNode(target.id, updates)
    }
  })
}
