import type { GUID } from '@open-pencil/kiwi/fig'
import type { NodeChange } from '@open-pencil/kiwi/fig/codec'
import { guidToString } from '@open-pencil/kiwi/fig/guid'

import { idOf, parentIdOf } from '../records/identity'

interface LinkedPropertyDefinition {
  id?: GUID
  parentPropDefId?: GUID
  [field: string]: unknown
}

/**
 * A record's property definitions with each that names a parent definition completed from the
 * nearest ancestor holding it. The ancestors run outward, have their own inheritance applied, and
 * are read only for a record that names one's definition.
 */
export function inheritFromAncestors(
  node: NodeChange,
  readAncestors: () => readonly NodeChange[]
): void {
  const definitions = node.componentPropDefs as LinkedPropertyDefinition[] | undefined
  if (!definitions?.some((definition) => definition.parentPropDefId)) return
  const ancestors = readAncestors()
  node.componentPropDefs = definitions.map((definition) => {
    if (!definition.parentPropDefId) return definition
    const id = guidToString(definition.parentPropDefId)
    for (const ancestor of ancestors) {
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
  const sources = index
  const pending = new Set<NodeChange>()
  const complete = new Set<NodeChange>()
  const resolve = (node: NodeChange): void => {
    if (complete.has(node)) return
    if (pending.has(node)) throw cyclicHierarchy(node)
    pending.add(node)
    const ancestors: NodeChange[] = []
    let parent = sources.get(parentIdOf(node) ?? '')
    const visited = new Set<NodeChange>([node])
    while (parent) {
      if (visited.has(parent)) throw cyclicHierarchy(parent)
      visited.add(parent)
      resolve(parent)
      ancestors.push(parent)
      parent = sources.get(parentIdOf(parent) ?? '')
    }
    inheritFromAncestors(node, () => ancestors)
    pending.delete(node)
    complete.add(node)
  }
  for (const node of changes) resolve(node)
}
