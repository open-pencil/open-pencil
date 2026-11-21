import { omit } from 'es-toolkit/object'
import { isEqual } from 'es-toolkit/predicate'

import type { SceneGraph } from '../graph'
import { enclosingInstances } from '../instances/main-component'
import {
  cloneInstanceOverrideState,
  deleteInstanceOverride,
  getInstanceOverride,
  hasInstanceOverride,
  type InstanceOverrideState,
  variableModeOverrideField
} from '../instances/overrides'
import type { SceneNode, VariableModeMap } from '../types'

export interface RemovedModeAssignments {
  variableModes: Map<string, VariableModeMap>
  instanceOverrides: Map<string, InstanceOverrideState>
}

type LostMode = (collectionId: string, modeId: string) => boolean

export function releaseModeAssignments(
  graph: SceneGraph,
  collectionId: string,
  modeId: string
): RemovedModeAssignments {
  return releaseAssignments(
    graph,
    graph.nodes.values(),
    (collection, mode) => collection === collectionId && mode === modeId
  )
}

export function releaseMissingModes(
  graph: SceneGraph,
  nodes: Iterable<SceneNode>
): RemovedModeAssignments {
  return releaseAssignments(graph, nodes, (collectionId, modeId) =>
    lacksMode(graph, collectionId, modeId)
  )
}

function lacksMode(graph: SceneGraph, collectionId: string, modeId: string): boolean {
  const collection = graph.variableCollections.get(collectionId)
  return collection !== undefined && !collection.modes.some((mode) => mode.modeId === modeId)
}

function lostCollections(node: SceneNode, lost: LostMode): string[] {
  return Object.entries(node.variableModes)
    .filter(([collectionId, modeId]) => lost(collectionId, modeId))
    .map(([collectionId]) => collectionId)
}

function releaseAssignments(
  graph: SceneGraph,
  nodes: Iterable<SceneNode>,
  lost: LostMode
): RemovedModeAssignments {
  const assigned = [...nodes].filter((node) => lostCollections(node, lost).length > 0)
  const removal: RemovedModeAssignments = {
    variableModes: new Map(assigned.map((node) => [node.id, node.variableModes])),
    instanceOverrides: new Map()
  }
  const released = new Map<string, string | undefined>()
  const releasedMode = (node: SceneNode, collectionId: string): string | undefined => {
    if (!Object.hasOwn(node.variableModes, collectionId)) {
      return undefined
    }
    const mode = node.variableModes[collectionId]
    if (!lost(collectionId, mode)) {
      return mode
    }
    const key = JSON.stringify([node.id, collectionId])
    if (released.has(key)) {
      return released.get(key)
    }
    released.set(key, undefined)
    const source = componentLayer(graph, node)
    const sourceMode = source ? releasedMode(source, collectionId) : undefined
    released.set(key, sourceMode)
    return sourceMode
  }
  const lostByNode = new Map(assigned.map((node) => [node, lostCollections(node, lost)]))
  for (const [node, collectionIds] of lostByNode) {
    const kept = omit(node.variableModes, collectionIds)
    const restored = Object.fromEntries(
      collectionIds.flatMap((collectionId) => {
        const mode = releasedMode(node, collectionId)
        return mode === undefined ? [] : [[collectionId, mode]]
      })
    )
    graph.updateNode(node.id, { variableModes: { ...kept, ...restored } })
  }
  for (const [node, collectionIds] of lostByNode) {
    dropMatchedModeOverrides(graph, node, collectionIds, removal)
  }
  return removal
}

function claimScopes(graph: SceneGraph, node: SceneNode): SceneNode[] {
  const enclosing = enclosingInstances(graph, node)
  return node.type === 'INSTANCE' ? [node, ...enclosing] : enclosing
}

function componentLayer(graph: SceneGraph, node: SceneNode): SceneNode | undefined {
  const recorded = claimScopes(graph, node)
    .map((scope) =>
      getInstanceOverride(scope.instanceOverrides, scope.id, node.id, 'sourceComponentId')
    )
    .find((source) => typeof source === 'string')
  const sourceId = typeof recorded === 'string' ? recorded : node.componentId
  return sourceId ? graph.nodes.get(sourceId) : undefined
}

function dropMatchedModeOverrides(
  graph: SceneGraph,
  node: SceneNode,
  collectionIds: string[],
  removal: RemovedModeAssignments
): void {
  const source = componentLayer(graph, node)
  const fields = collectionIds.map((collectionId) => variableModeOverrideField(collectionId))
  if (source && isEqual(node.variableModes, source.variableModes)) {
    fields.push('variableModes')
  }
  for (const scope of claimScopes(graph, node)) {
    dropClaims(graph, scope, node, fields, removal)
  }
}

function dropClaims(
  graph: SceneGraph,
  scope: SceneNode,
  node: SceneNode,
  fields: string[],
  removal: RemovedModeAssignments
): void {
  const claimed = fields.filter((field) =>
    hasInstanceOverride(scope.instanceOverrides, scope.id, node.id, field)
  )
  if (claimed.length === 0) {
    return
  }
  if (!removal.instanceOverrides.has(scope.id)) {
    removal.instanceOverrides.set(scope.id, scope.instanceOverrides)
  }
  const overrides = cloneInstanceOverrideState(scope.instanceOverrides)
  for (const field of claimed) {
    deleteInstanceOverride(overrides, scope.id, node.id, field)
  }
  graph.updateNode(scope.id, { instanceOverrides: overrides })
}
