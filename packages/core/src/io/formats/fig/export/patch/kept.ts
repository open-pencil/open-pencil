import { partition } from 'es-toolkit/array'

import { isUnusedDeletedComponent } from '@open-pencil/fig/node-change'
import type { SceneGraph, SceneNode } from '@open-pencil/scene-graph'

/** Main components a delete kept on the internal page for their instances. */
function keptComponents(graph: SceneGraph): { internal?: SceneNode; kept: SceneNode[] } {
  const internal = graph.getPages(true).find((page) => page.internalOnly)
  if (!internal) return { kept: [] }
  const kept = graph.getChildren(internal.id).filter((child) => child.deletedFrom.length > 0)
  return { internal, kept }
}

/**
 * Records the kept main components an instance in the graph uses, which no edit records, and the
 * internal page when the archive lacks it. Returns those no instance uses, which a save leaves out.
 */
export function addKeptComponents(
  graph: SceneGraph,
  isArchived: (id: string) => boolean,
  add: (id: string) => unknown
): ReadonlySet<string> {
  const { internal, kept } = keptComponents(graph)
  const [left, used] = partition(kept, (child) => isUnusedDeletedComponent(graph, child))
  if (internal && used.length > 0 && !isArchived(internal.id)) add(internal.id)
  for (const child of used) add(child.id)
  return new Set(left.map((child) => child.id))
}

/**
 * The kept main components no instance in the graph uses, with the variants of a set: pages not
 * loaded yet may still hold instances of them.
 */
export function unusedKeptComponentLayers(graph: SceneGraph): SceneNode[] {
  return keptComponents(graph)
    .kept.filter((child) => isUnusedDeletedComponent(graph, child))
    .flatMap((child) =>
      child.type === 'COMPONENT_SET' ? [child, ...graph.getChildren(child.id)] : [child]
    )
}
