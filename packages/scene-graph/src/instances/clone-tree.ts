// The ids a cloned layer tree takes: copies inside a cloned instance are named after the clone.
import type { SceneGraph } from '../graph'
import type { SceneNode } from '../types'
import { ownOverrides } from './adopt'
import { instanceLayerId, isInstanceLayerId, parseInstanceLayerId } from './layer-ids'
import type { InstanceOverrideState, OverridePath } from './overrides'

/** An instance being cloned: its id in the original, its clone's, and its path in its owner. */
interface CloneScope {
  readonly from: string
  readonly owner: string
  readonly prefix: OverridePath
}

/**
 * The id each layer in `root`'s tree takes in its clone. Layers of their own get fresh ids, and
 * so does a copy cloned out of its instance, which becomes a layer of its own; a copy inside an
 * instance cloned with it is named after the clone, through the clones of the component layers
 * its path names when those are cloned too.
 */
export function clonedLayerIds(graph: SceneGraph, root: SceneNode): Map<string, string> {
  const ids = new Map<string, string>()
  const issued = new Set<string>()
  const copies: Array<{ id: string; path: OverridePath; scope: CloneScope }> = []
  const visit = (node: SceneNode, scope: CloneScope | null) => {
    const address = parseInstanceLayerId(node.id)
    let next = scope
    const prefix = scope?.prefix ?? []
    const named =
      address &&
      scope &&
      address.owner === scope.from &&
      prefix.every((segment, index) => address.path[index] === segment)
    if (address && scope && named) {
      copies.push({ id: node.id, path: address.path.slice(prefix.length), scope })
    } else {
      const id = graph.nextNodeId(issued)
      ids.set(node.id, id)
      if (node.type === 'INSTANCE')
        next = { from: address?.owner ?? node.id, owner: id, prefix: address?.path ?? [] }
    }
    for (const child of graph.getChildren(node.id)) visit(child, next)
  }
  visit(root, null)
  // The component layers a path names may be cloned along, after the copies naming them.
  const segment = (id: string) => ids.get(id) ?? id
  for (const { id, path, scope } of copies)
    ids.set(id, instanceLayerId(scope.owner, path.map(segment)))
  return ids
}

/**
 * The overrides the clone of `source` records, when they differ from its own: a copy of a
 * nested instance cloned out of its instance becomes an instance of its own, holding what its
 * owner overrode inside it and what the layers it copies override.
 */
export function clonedLayerOverrides(
  graph: SceneGraph,
  source: SceneNode,
  ids: ReadonlyMap<string, string>
): InstanceOverrideState | undefined {
  const address = parseInstanceLayerId(source.id)
  const cloneId = ids.get(source.id)
  if (source.type !== 'INSTANCE' || !address || !cloneId || isInstanceLayerId(cloneId))
    return undefined
  const owner = graph.getNode(address.owner)
  return owner
    ? ownOverrides(graph, { node: source, prefix: address.path }, owner.instanceOverrides)
    : undefined
}
