import { leavingSetChanges } from '../components/owner'
import type { SceneGraph } from '../graph'
import { internalCanvas } from '../shared-styles'
import type { SceneNode } from '../types'

/**
 * The main components and sets inside layers about to be deleted that an instance outside them
 * still uses, and so stay as Figma keeps them. A set counts whole.
 */
export function usedMainComponents(graph: SceneGraph, rootIds: readonly string[]): SceneNode[] {
  const deleted = new Set<string>()
  const subtree = (id: string): string[] => subtreeIds(graph, id)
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
  // A layer inside another one being deleted is reached through it, so it is no root of its own:
  // scanned again, a variant of a kept set would leave the set.
  const requested = new Set(rootIds)
  const roots = rootIds.flatMap((id) => {
    const node = graph.getNode(id)
    if (!node?.parentId) return node ? [node] : []
    const nested = graph.closest(node.parentId, (parent) => requested.has(parent.id))
    return nested ? [] : [node]
  })
  // A kept component keeps the instances inside it, which may keep other components in turn.
  let found = true
  while (found) found = roots.reduce((any, root) => keepUnder(root) || any, false)
  // One kept first can turn out to sit inside one a later pass keeps, and stays in it.
  return kept.filter(
    (node) => !node.parentId || !graph.closest(node.parentId, (parent) => keptIds.has(parent.id))
  )
}

/**
 * The main components a delete kept on the internal page that no instance uses any more, counted
 * together: one used only from inside another unused one is unused too. A save leaves them out,
 * as Figma's does, and writes the others whole, so every instance inside one it writes counts.
 * `usedElsewhere` names kept components instances outside the graph use, as on pages not loaded.
 */
export function unusedKeptComponents(
  graph: SceneGraph,
  usedElsewhere: ReadonlySet<string> = new Set()
): ReadonlySet<string> {
  const internal = graph.getPages(true).find((page) => page.internalOnly)
  if (!internal) return new Set()
  const unused = new Set(
    graph
      .getChildren(internal.id)
      .filter((child) => child.deletedFrom.length > 0 && !usedElsewhere.has(child.id))
      .map((node) => node.id)
  )
  // A component used by a layer nested in it is written whole, instances of others among it.
  for (;;) {
    const used = usedMainComponents(graph, [...unused]).flatMap(
      (node) => graph.closest(node.id, (each) => unused.has(each.id))?.id ?? []
    )
    if (used.length === 0) return unused
    for (const id of used) unused.delete(id)
  }
}

/**
 * Readies layers for deletion as Figma deletes a main component: each of `usedMainComponents`
 * moves to the internal page with `deletedFrom` naming the page and layers it sat in. Its
 * instances keep their contents and overrides, and a `.fig` save writes it as Figma does. One
 * kept already, deleted again, keeps where it was first deleted from. Returns the layers moved
 * and every layer inside them, which the caller must not delete.
 */
export function keepUsedMainComponents(
  graph: SceneGraph,
  rootIds: readonly string[]
): ReadonlySet<string> {
  const kept = usedMainComponents(graph, rootIds)
  if (kept.length === 0) return new Set()
  const internal = internalCanvas(graph)
  for (const node of kept) {
    const deletedFrom = node.deletedFrom.length > 0 ? node.deletedFrom : ancestorIds(graph, node)
    const propertyChanges = leavingSetChanges(graph, node)
    graph.reparentNode(node.id, internal.id)
    graph.updateNode(node.id, { deletedFrom, ...propertyChanges })
  }
  return new Set(kept.flatMap((node) => subtreeIds(graph, node.id)))
}

export function deleteKeepingUsedMainComponents(graph: SceneGraph, ids: readonly string[]): void {
  const kept = keepUsedMainComponents(graph, ids)
  for (const id of ids) {
    if (!kept.has(id)) {
      graph.deleteNode(id)
    }
  }
}

function subtreeIds(graph: SceneGraph, id: string): string[] {
  return [id, ...(graph.getNode(id)?.childIds ?? []).flatMap((child) => subtreeIds(graph, child))]
}

/** The page and layers above a layer, outermost first. */
function ancestorIds(graph: SceneGraph, node: SceneNode): string[] {
  const ids: string[] = []
  // `closest` stops on a parent cycle in bad data.
  graph.closest(node.parentId ?? graph.rootId, (parent) => {
    if (parent.id !== graph.rootId) ids.unshift(parent.id)
    return parent.id === graph.rootId
  })
  return ids
}
