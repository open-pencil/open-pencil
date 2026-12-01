import type { SceneGraph } from '../graph'
import { internalCanvas } from '../shared-styles'
import type { SceneNode } from '../types'

/**
 * Readies layers for deletion as Figma deletes a main component: one an instance outside them
 * still uses stays, moved to the internal page with `deletedFrom` naming the page and layers it
 * sat in, and a component set moves whole. Its instances keep their contents and overrides, and
 * a `.fig` save writes it as Figma does. Returns the layers moved, which the caller must not
 * delete.
 */
export function keepUsedMainComponents(
  graph: SceneGraph,
  rootIds: readonly string[]
): ReadonlySet<string> {
  const deleted = new Set<string>()
  const subtree = (id: string): string[] => [
    id,
    ...(graph.getNode(id)?.childIds ?? []).flatMap(subtree)
  ]
  for (const id of rootIds) for (const each of subtree(id)) deleted.add(each)
  const usedOutside = (component: SceneNode): boolean =>
    [...(graph.instanceIndex.get(component.id) ?? [])].some(
      (id) => graph.getNode(id) !== undefined && !deleted.has(id)
    )
  const isUsed = (node: SceneNode): boolean =>
    node.type === 'COMPONENT_SET'
      ? graph.getChildren(node.id).some((variant) => usedOutside(variant))
      : node.type === 'COMPONENT' && usedOutside(node)
  const kept: SceneNode[] = []
  const keptIds = new Set<string>()
  /** Keeps the used components under `node`; returns whether it kept any. */
  const keepUnder = (node: SceneNode): boolean => {
    if (keptIds.has(node.id)) return false
    if (!isUsed(node)) {
      return graph.getChildren(node.id).reduce((found, child) => keepUnder(child) || found, false)
    }
    kept.push(node)
    keptIds.add(node.id)
    for (const id of subtree(node.id)) deleted.delete(id)
    return true
  }
  const roots = rootIds.flatMap((id) => graph.getNode(id) ?? [])
  // A kept component keeps the instances inside it, which may keep other components in turn.
  let found = true
  while (found) found = roots.reduce((any, root) => keepUnder(root) || any, false)
  if (kept.length === 0) return keptIds
  const internal = internalCanvas(graph)
  for (const node of kept) {
    const deletedFrom = ancestorIds(graph, node)
    graph.reparentNode(node.id, internal.id)
    graph.updateNode(node.id, { deletedFrom })
  }
  return keptIds
}

/** The page and layers above a layer, outermost first. */
function ancestorIds(graph: SceneGraph, node: SceneNode): string[] {
  const ids: string[] = []
  let parent = node.parentId ? graph.getNode(node.parentId) : undefined
  while (parent && parent.id !== graph.rootId) {
    ids.unshift(parent.id)
    parent = parent.parentId ? graph.getNode(parent.parentId) : undefined
  }
  return ids
}
