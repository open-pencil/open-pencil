import type { FigUnreadVariable } from '@open-pencil/fig'
import {
  claimNewGuid,
  collectionPluginDataNodeChange,
  parseGuidOrNull,
  variableMetadataNodeChange,
  variableValueToKiwi
} from '@open-pencil/fig/node-change'
import type { GUID } from '@open-pencil/kiwi/fig'
import type { NodeChange } from '@open-pencil/kiwi/fig/codec'
import { guidToString, stringToGuid } from '@open-pencil/kiwi/fig/guid'
import type { SceneGraph, SceneNode, VariableCollectionMode } from '@open-pencil/scene-graph'
import { fractionalPosition, orderKeyBetween } from '@open-pencil/scene-graph/order-keys'
import { everyVariableIdOf, modesDefaultFirst } from '@open-pencil/scene-graph/variables'

/**
 * Identity allocation shared by the two writers. The document exporter and the clipboard
 * both emit variables, modes and shared styles ahead of the nodes that reference them; when
 * each allocated its own way the two drifted.
 */
export function assignVariableGuid(
  id: string,
  localIdCounter: { value: number },
  assignedGuidValues: Set<string>,
  nodeSourceGuidValues: Set<string>,
  keepsGuid: (id: string) => boolean = () => true
): GUID {
  const own = keepsGuid(id) ? parseGuidOrNull(id) : null
  if (own && !assignedGuidValues.has(id) && !nodeSourceGuidValues.has(id)) {
    assignedGuidValues.add(id)
    return own
  }
  return claimNewGuid(0, localIdCounter, assignedGuidValues)
}

export function variableResourceIds(graph: SceneGraph): string[] {
  return [
    ...graph.variables.keys(),
    ...[...graph.variableCollections].flatMap(([collectionId, { modes }]) => [
      collectionId,
      ...modes.map(({ modeId }) => modeId)
    ])
  ]
}

export function assignVariableGuids(
  graph: SceneGraph,
  localIdCounter: { value: number },
  varIdToGuid: Map<string, GUID>,
  modeIdToGuid: Map<string, GUID>,
  assignedGuidValues: Set<string>,
  nodeSourceGuidValues: Set<string>,
  keepsGuid?: (id: string) => boolean
): void {
  for (const [colId, col] of graph.variableCollections) {
    const colGuid = assignVariableGuid(
      colId,
      localIdCounter,
      assignedGuidValues,
      nodeSourceGuidValues,
      keepsGuid
    )
    varIdToGuid.set(colId, colGuid)
    for (const mode of col.modes) {
      const modeGuid = assignVariableGuid(
        mode.modeId,
        localIdCounter,
        assignedGuidValues,
        nodeSourceGuidValues,
        keepsGuid
      )
      modeIdToGuid.set(mode.modeId, modeGuid)
    }
    for (const varId of everyVariableIdOf(graph, colId)) {
      const varGuid = assignVariableGuid(
        varId,
        localIdCounter,
        assignedGuidValues,
        nodeSourceGuidValues,
        keepsGuid
      )
      varIdToGuid.set(varId, varGuid)
    }
  }
}

/**
 * Where Figma lists each mode: where the file saved it, and a new mode after the rest. A
 * collection made in OpenPencil lists its modes in their order.
 */
function modeSortPositions(modes: readonly VariableCollectionMode[]) {
  if (modes.every((mode) => !mode.sortPosition))
    return modes.map((mode, index) => ({ mode, sortPosition: fractionalPosition(index) }))
  let last = modes.reduce<string | null>(
    (highest, mode) =>
      mode.sortPosition && (!highest || mode.sortPosition > highest) ? mode.sortPosition : highest,
    null
  )
  return modes.map((mode) => {
    if (mode.sortPosition) return { mode, sortPosition: mode.sortPosition }
    last = orderKeyBetween(last, null)
    return { mode, sortPosition: last }
  })
}

/**
 * Shared styles live on the internal canvas and need a GUID before any node cites them. A style
 * read from Figma keeps the GUID it came with, which its ID spells; the others take new ones.
 */
export function assignSharedStyleGuids(
  styles: readonly SceneNode[],
  localIdCounter: { value: number },
  nodeIdToGuid: Map<string, GUID>,
  assignedGuidValues: Set<string>
): void {
  for (const style of styles) {
    if (nodeIdToGuid.has(style.id)) continue
    // A style read from Figma keeps its GUID, compared in the form the ID parses to.
    const imported = style.source.id ? parseGuidOrNull(style.source.id) : null
    const value = imported ? guidToString(imported) : null
    if (imported && value && !assignedGuidValues.has(value)) {
      nodeIdToGuid.set(style.id, imported)
      assignedGuidValues.add(value)
      continue
    }
    nodeIdToGuid.set(style.id, claimNewGuid(1, localIdCounter, assignedGuidValues))
  }
}

/**
 * Order keys for one parent, in call order. Collections, variables, shared styles and the
 * canvas's own layers all append to the internal canvas, so they share one sequence rather
 * than each numbering from zero and handing siblings the same key.
 */
export function sequentialPositions(start = 0): () => string {
  let index = start
  return () => fractionalPosition(index++)
}

/**
 * The document's collections and variables, deleted ones included, then the variable records it
 * never read, which go back as the file saved them unless their collection is gone.
 */
export function appendVariableNodeChanges(
  graph: SceneGraph,
  changes: NodeChange[],
  parent: GUID,
  ids: Map<string, GUID>,
  modes: Map<string, GUID>,
  nextPosition: () => string = sequentialPositions(),
  unread: readonly FigUnreadVariable[] = []
): void {
  const modeKey = (modeId: string) => guidToString(modes.get(modeId) ?? stringToGuid(modeId))
  for (const collection of graph.variableCollections.values()) {
    const guid = ids.get(collection.id) ?? stringToGuid(collection.id)
    changes.push({
      guid,
      parentIndex: { guid: parent, position: nextPosition() },
      type: 'VARIABLE_SET',
      name: collection.name,
      phase: 'CREATED',
      strokeAlign: 'CENTER',
      strokeJoin: 'BEVEL',
      variableSetModes: modeSortPositions(modesDefaultFirst(collection)).map(
        ({ mode, sortPosition }) => ({
          id: modes.get(mode.modeId) ?? stringToGuid(mode.modeId),
          name: mode.name,
          sortPosition
        })
      ),
      pluginData: collectionPluginDataNodeChange(collection, modeKey),
      key: collection.key,
      version: collection.version,
      isPublishable: collection.hiddenFromPublishing ? false : undefined,
      ...(collection.deleted ? { isSoftDeleted: true } : {})
    })
    const variables = everyVariableIdOf(graph, collection.id).flatMap(
      (id) => graph.variables.get(id) ?? []
    )
    for (const variable of variables) {
      const id = variable.id
      changes.push({
        guid: ids.get(id) ?? stringToGuid(id),
        parentIndex: { guid: parent, position: nextPosition() },
        type: 'VARIABLE',
        name: variable.name,
        phase: 'CREATED',
        strokeAlign: 'CENTER',
        strokeJoin: 'BEVEL',
        // A collection with a library key is named by it, as Figma names a library's.
        variableSetID: collection.key
          ? { assetRef: { key: collection.key, version: collection.version } }
          : { guid },
        variableResolvedType: variable.type,
        variableDataValues: {
          entries: Object.entries(variable.valuesByMode).map(([mode, value]) => ({
            modeID: modes.get(mode) ?? stringToGuid(mode),
            variableData: variableValueToKiwi(graph, value, variable.type, ids, modes)
          }))
        },
        ...variableMetadataNodeChange(variable, modeKey),
        key: variable.key,
        version: variable.version,
        ...(variable.deleted ? { isSoftDeleted: true } : {})
      })
    }
  }
  for (const { record, collectionId } of unread) {
    // One the file already left without a collection stays as it was.
    if (collectionId && !graph.variableCollections.has(collectionId)) continue
    const written = structuredClone(record)
    // A record named its collection as its parent, which the internal canvas now is.
    if (!written.variableSetID && collectionId)
      written.variableSetID = { guid: ids.get(collectionId) ?? stringToGuid(collectionId) }
    changes.push({ ...written, parentIndex: { guid: parent, position: nextPosition() } })
  }
}
