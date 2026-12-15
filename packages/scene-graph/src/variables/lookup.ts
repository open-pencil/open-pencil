import type { SceneGraph } from '../graph'
import type { Variable, VariableCollection, VariableCollectionMode } from '../types'

/** What a reference by ID or name finds: one match, none, or several that share the name. */
export type NamedLookup<T> =
  | { kind: 'found'; value: T }
  | { kind: 'missing' }
  | { kind: 'ambiguous'; matches: T[] }

function byName<T extends { name: string }>(items: Iterable<T>, name: string): NamedLookup<T> {
  const matches = [...items].filter((item) => item.name === name)
  if (matches.length === 1) return { kind: 'found', value: matches[0] }
  return matches.length === 0 ? { kind: 'missing' } : { kind: 'ambiguous', matches }
}

/** The collection with this ID or, failing that, the one with this exact name. */
export function lookupCollection(graph: SceneGraph, ref: string): NamedLookup<VariableCollection> {
  const byId = graph.variableCollections.get(ref)
  if (byId) return { kind: 'found', value: byId }
  return byName(graph.getLiveCollections(), ref)
}

/** The mode of `collection` with this ID or, failing that, the one with this exact name. */
export function lookupMode(
  collection: VariableCollection,
  ref: string
): NamedLookup<VariableCollectionMode> {
  const byId = collection.modes.find((mode) => mode.modeId === ref)
  if (byId) return { kind: 'found', value: byId }
  return byName(collection.modes, ref)
}

/**
 * The variable with this ID or, failing that, the one with this exact name, as a spec's
 * `:token{name}` names it. Variable names group with slashes (`color/primary`), so a name that
 * matches no variable is tried once more as `Collection/variable`, its first segment naming the
 * collection.
 */
export function lookupVariable(graph: SceneGraph, ref: string): NamedLookup<Variable> {
  const byId = graph.variables.get(ref)
  if (byId) return { kind: 'found', value: byId }
  const named = byName(graph.getLiveVariables(), ref)
  if (named.kind !== 'missing') return named
  const slash = ref.indexOf('/')
  if (slash <= 0) return named
  const collection = lookupCollection(graph, ref.slice(0, slash))
  if (collection.kind !== 'found') return { kind: 'missing' }
  const id = collection.value.id
  const rest = ref.slice(slash + 1)
  return byName(
    graph.getLiveVariables().filter((variable) => variable.collectionId === id),
    rest
  )
}
