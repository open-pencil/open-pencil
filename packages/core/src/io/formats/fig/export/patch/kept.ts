import type { SceneGraph, SceneNode } from '@open-pencil/scene-graph'
import { unusedKeptComponents } from '@open-pencil/scene-graph/instances'

/**
 * Records the kept main components an instance still uses, which no edit records, and the
 * internal page when the archive lacks it. Returns those no instance uses, which a save leaves out.
 */
export function addKeptComponents(
  graph: SceneGraph,
  isArchived: (id: string) => boolean,
  add: (id: string) => unknown
): ReadonlySet<string> {
  const internal = graph.getPages(true).find((page) => page.internalOnly)
  if (!internal) return new Set()
  const unused = unusedKeptComponents(graph)
  const used = graph
    .getChildren(internal.id)
    .filter((child) => child.deletedFrom.length > 0 && !unused.has(child.id))
  if (used.length > 0 && !isArchived(internal.id)) add(internal.id)
  for (const child of used) add(child.id)
  return unused
}

/**
 * The kept main components no instance in the graph uses, with the variants of a set: pages not
 * loaded yet may still hold instances of them.
 */
export function unusedKeptComponentLayers(graph: SceneGraph): SceneNode[] {
  return [...unusedKeptComponents(graph)].flatMap((id) => {
    const node = graph.getNode(id)
    if (!node) return []
    return node.type === 'COMPONENT_SET' ? [node, ...graph.getChildren(id)] : [node]
  })
}
