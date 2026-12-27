import type { SceneGraph, SceneNode, Variable, VariableCollection } from '@open-pencil/scene-graph'
import { remapInstanceOverrideState } from '@open-pencil/scene-graph/instances/overrides'
import {
  libraryModeOf,
  matchLibraryResources,
  remappedResourceReferences,
  withoutLibraryKey,
  type LayerDependencies,
  type LibraryReuse
} from '@open-pencil/scene-graph/transfer'
import { mapVariableValueReferences } from '@open-pencil/scene-graph/variables'

export interface ClipboardVariables {
  variables: Variable[]
  collections: VariableCollection[]
}

/** The variables and collections a copy depends on. */
export function captureClipboardVariables(
  graph: SceneGraph,
  dependencies: LayerDependencies
): ClipboardVariables {
  const variables = [...dependencies.variables].flatMap((id) => {
    const variable = graph.variables.get(id)
    return variable ? [structuredClone(variable)] : []
  })
  const collections = [...dependencies.collections].flatMap((id) => {
    const collection = graph.variableCollections.get(id)
    return collection ? [structuredClone(collection)] : []
  })
  return { variables, collections }
}

/**
 * Adds a copy's variables and collections to `graph` under new IDs, except the library ones it
 * already holds, which the copy's layers bind to instead, and a variable new to a library
 * collection it holds joins that collection (`matchLibraryResources`).
 */
export function importClipboardVariables(
  graph: SceneGraph,
  dependencies: ClipboardVariables,
  reuse: LibraryReuse = matchLibraryResources(graph, { ...dependencies, styles: [] })
) {
  const variableIds = new Map(
    dependencies.variables.map((variable) => [
      variable.id,
      reuse.variables.get(variable.id) ?? crypto.randomUUID()
    ])
  )
  const collectionIds = new Map(
    dependencies.collections.map((collection) => [
      collection.id,
      reuse.collections.get(collection.id) ?? crypto.randomUUID()
    ])
  )
  const modeIds = new Map(
    dependencies.collections.flatMap((collection) =>
      collection.modes.map(
        (mode) => [mode.modeId, reuse.modes.get(mode.modeId) ?? crypto.randomUUID()] as const
      )
    )
  )
  const own = <T extends { id: string; key?: string; version?: string }>(item: T): T =>
    reuse.local.has(item.id) ? withoutLibraryKey(item) : item
  const collections = dependencies.collections
    .filter((collection) => !reuse.collections.has(collection.id))
    .map(own)
    .map((collection) => ({
      ...structuredClone(collection),
      id: collectionIds.get(collection.id) ?? collection.id,
      modes: collection.modes.map((mode) => ({
        ...mode,
        modeId: modeIds.get(mode.modeId) ?? mode.modeId,
        // A library collection remembers its library modes, so a later paste pairs them.
        ...(collection.key ? { libraryModeId: libraryModeOf(mode) } : {})
      })),
      defaultModeId: modeIds.get(collection.defaultModeId) ?? collection.defaultModeId,
      variableIds: collection.variableIds.flatMap((id) => {
        const mapped = variableIds.get(id)
        return mapped ? [mapped] : []
      })
    }))
  const variables = dependencies.variables
    .filter((variable) => !reuse.variables.has(variable.id))
    .map(own)
    .map((variable) => ({
      ...structuredClone(variable),
      id: variableIds.get(variable.id) ?? variable.id,
      collectionId: collectionIds.get(variable.collectionId) ?? variable.collectionId,
      valuesByMode: Object.fromEntries(
        Object.entries(variable.valuesByMode).map(([mode, value]) => [
          modeIds.get(mode) ?? mode,
          mapVariableValueReferences(
            value,
            (id) => variableIds.get(id) ?? id,
            (id) => modeIds.get(id) ?? id
          )
        ])
      )
    }))
  const added = new Set(collections.map((collection) => collection.id))
  function apply() {
    for (const collection of collections) graph.addCollection(structuredClone(collection))
    // Adding a variable lists it in its collection, a library collection the document holds too.
    for (const variable of variables) graph.addVariable(structuredClone(variable))
  }
  function revert() {
    for (const variable of variables)
      if (!added.has(variable.collectionId)) graph.removeVariable(variable.id)
    for (const collection of collections) graph.removeCollection(collection.id)
  }
  return { variableIds, collectionIds, modeIds, apply, revert }
}

/** Remap only declared references; never rewrite arbitrary node strings. */
export function remapClipboardVariableBindings(
  node: SceneNode,
  variables: ReadonlyMap<string, string>,
  collections: ReadonlyMap<string, string>,
  modeIds: ReadonlyMap<string, string> = new Map(),
  styleIds: ReadonlyMap<string, string> = new Map()
): void {
  const variable = (id: string) => variables.get(id) ?? id
  const collection = (id: string) => collections.get(id) ?? id
  const mode = (id: string) => modeIds.get(id) ?? id
  const style = (id: string) => styleIds.get(id) ?? id
  Object.assign(node, remappedResourceReferences(node, { variable, collection, mode, style }))
  node.instanceOverrides = remapInstanceOverrideState(node.instanceOverrides, {
    node: (id) => id,
    variable,
    collection,
    mode,
    style
  })
}
