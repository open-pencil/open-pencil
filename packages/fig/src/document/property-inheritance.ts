import type { GUID } from '@open-pencil/kiwi/fig'
import type { NodeChange } from '@open-pencil/kiwi/fig/codec'
import { guidToString } from '@open-pencil/kiwi/fig/guid'

import { idOf, parentIdOf } from '../instance-overrides/source-index'

interface LinkedPropertyDefinition {
  id?: GUID
  parentPropDefId?: GUID
  [field: string]: unknown
}

/**
 * A record's property definitions with each that names a parent definition completed from the
 * nearest ancestor holding it. `ancestors` run outward and have their own inheritance applied;
 * they are walked only for a definition that names a parent, and only up to the one holding it.
 */
export function inheritFromAncestors(
  node: NodeChange,
  ancestors: () => Iterable<NodeChange>
): void {
  const definitions = node.componentPropDefs as LinkedPropertyDefinition[] | undefined
  if (!definitions) return
  node.componentPropDefs = definitions.map((definition) => {
    if (!definition.parentPropDefId) return definition
    const id = guidToString(definition.parentPropDefId)
    for (const ancestor of ancestors()) {
      const matches = (
        (ancestor.componentPropDefs as LinkedPropertyDefinition[] | undefined) ?? []
      ).filter((candidate) => candidate.id && guidToString(candidate.id) === id)
      if (matches.length > 1) throw new Error(`Ambiguous parent property ${id}`)
      if (matches.length === 1) return { ...structuredClone(matches[0]), ...definition }
    }
    throw new Error(`Missing parent property ${id}`)
  })
}

/**
 * A record's copies of its parent's property definitions, each by its own id to the id of the
 * definition it copies, as a variant copies its set's boolean, text, swap, and slot properties.
 */
export function linkedPropertyCopies(node: NodeChange): Map<string, string> {
  const copies = new Map<string, string>()
  for (const definition of (node.componentPropDefs as LinkedPropertyDefinition[] | undefined) ?? [])
    if (definition.id && definition.parentPropDefId)
      copies.set(guidToString(definition.id), guidToString(definition.parentPropDefId))
  return copies
}

/** The error for a record whose parent chain leads back to it. */
export function cyclicHierarchy(record: NodeChange): Error {
  return new Error(`Cyclic source hierarchy at ${idOf(record) ?? 'a record without an ID'}`)
}

/** Resolve definition inheritance only within the source node's ancestry. */
export function inheritComponentPropertyDefinitions(
  changes: readonly NodeChange[],
  index: ReadonlyMap<string, NodeChange>
): void {
  const parentOf = (node: NodeChange) => index.get(parentIdOf(node) ?? '')
  const complete = new Set<NodeChange>()
  function* ancestorsOf(node: NodeChange): Generator<NodeChange> {
    for (let parent = parentOf(node); parent; parent = parentOf(parent)) yield parent
  }
  for (const node of changes) {
    // The record and its ancestors not yet resolved, resolved outermost first, so each finds its
    // ancestors complete and a deep hierarchy never recurses.
    const chain: NodeChange[] = []
    const seen = new Set<NodeChange>()
    for (let at: NodeChange | undefined = node; at && !complete.has(at); at = parentOf(at)) {
      if (seen.has(at)) throw cyclicHierarchy(at)
      seen.add(at)
      chain.push(at)
    }
    for (const at of chain.toReversed()) {
      inheritFromAncestors(at, () => ancestorsOf(at))
      complete.add(at)
    }
  }
}
