import type { SceneGraph } from '@open-pencil/scene-graph'
import { unusedKeptComponents } from '@open-pencil/scene-graph/instances'

/**
 * Records the kept main components an instance still uses, which no edit records, and the
 * internal page when the archive lacks it. `usedElsewhere` names those used on pages not loaded.
 * Returns those no instance uses, which a save leaves out.
 */
export function addKeptComponents(
  graph: SceneGraph,
  isArchived: (id: string) => boolean,
  add: (id: string) => unknown,
  usedElsewhere: ReadonlySet<string>
): ReadonlySet<string> {
  const internal = graph.getPages(true).find((page) => page.internalOnly)
  if (!internal) return new Set()
  const unused = unusedKeptComponents(graph, usedElsewhere)
  const used = graph
    .getChildren(internal.id)
    .filter((child) => child.deletedFrom.length > 0 && !unused.has(child.id))
  if (used.length > 0 && !isArchived(internal.id)) add(internal.id)
  for (const child of used) add(child.id)
  return unused
}

/**
 * The kept main components no loaded instance uses that an instance on a page not loaded yet
 * does, asked of the archive rather than loading those pages: they hold no edits, and the save
 * only needs to know the components are still used.
 */
export async function keptUsedOnUnloadedPages(
  graph: SceneGraph,
  archive: {
    guidOf(layerId: string): string | undefined
    pagesUsing(componentGuids: string[]): Promise<string[]>
    isUnloaded(pageGuid: string): boolean
  }
): Promise<ReadonlySet<string>> {
  const used = new Set<string>()
  for (const id of unusedKeptComponents(graph)) {
    const node = graph.getNode(id)
    if (!node) continue
    const layers = node.type === 'COMPONENT_SET' ? [node, ...graph.getChildren(id)] : [node]
    const guids = layers.flatMap((layer) => archive.guidOf(layer.id) ?? [])
    if (guids.length === 0) continue
    if ((await archive.pagesUsing(guids)).some((page) => archive.isUnloaded(page))) used.add(id)
  }
  return used
}
