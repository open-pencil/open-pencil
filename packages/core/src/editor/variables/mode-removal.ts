import type { SceneGraph, VariableCollectionMode, VariableValue } from '@open-pencil/scene-graph'
import { cloneInstanceOverrideState } from '@open-pencil/scene-graph/instances/overrides'
import type { RemovedModeAssignments } from '@open-pencil/scene-graph/variables'

export interface RemovedMode {
  collectionId: string
  mode: VariableCollectionMode
  index: number
  wasDefault: boolean
  values: Map<string, VariableValue>
  released: RemovedModeAssignments
}

export function removeModeRestorably(
  graph: SceneGraph,
  collectionId: string,
  modeId: string
): RemovedMode | undefined {
  const collection = graph.variableCollections.get(collectionId)
  if (!collection || collection.modes.length <= 1) {
    return undefined
  }
  const mode = collection.modes.find((m) => m.modeId === modeId)
  if (!mode) {
    return undefined
  }
  const values = new Map<string, VariableValue>()
  for (const varId of collection.variableIds) {
    const value = graph.variables.get(varId)?.valuesByMode[modeId]
    if (value !== undefined) {
      values.set(varId, structuredClone(value))
    }
  }
  const removed = {
    collectionId,
    mode: structuredClone(mode),
    index: collection.modes.indexOf(mode),
    wasDefault: collection.defaultModeId === modeId,
    values
  }
  return { ...removed, released: graph.removeMode(collectionId, modeId) }
}

export function redoModeRemoval(graph: SceneGraph, removed: RemovedMode): void {
  removed.released = graph.removeMode(removed.collectionId, removed.mode.modeId)
}

export function restoreRemovedMode(graph: SceneGraph, removed: RemovedMode): void {
  const { collectionId, mode } = removed
  graph.addMode(collectionId, mode.modeId, mode.name)
  const collection = graph.variableCollections.get(collectionId)
  if (collection) {
    graph.willChangeCollection(collectionId)
    collection.modes = collection.modes
      .filter((m) => m.modeId !== mode.modeId)
      .toSpliced(removed.index, 0, structuredClone(mode))
  }
  for (const [varId, value] of removed.values) {
    const variable = graph.variables.get(varId)
    if (variable) {
      graph.willChangeVariable(varId)
      variable.valuesByMode[mode.modeId] = structuredClone(value)
    }
  }
  if (removed.wasDefault) {
    graph.setDefaultMode(collectionId, mode.modeId)
  }
  restoreModeAssignments(graph, removed.released)
}

function restoreModeAssignments(graph: SceneGraph, released: RemovedModeAssignments): void {
  for (const [id, instanceOverrides] of released.instanceOverrides) {
    graph.updateNode(id, { instanceOverrides: cloneInstanceOverrideState(instanceOverrides) })
  }
  for (const [id, variableModes] of released.variableModes) {
    graph.updateNode(id, { variableModes: { ...variableModes } })
  }
}
