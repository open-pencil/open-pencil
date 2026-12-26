import { isEqual } from 'es-toolkit'

import type { SceneGraph } from '@open-pencil/scene-graph'
import { keepUsedMainComponents } from '@open-pencil/scene-graph/instances'
import {
  OPEN_PENCIL_PLUGIN_DATA,
  readPluginData,
  withPluginData
} from '@open-pencil/scene-graph/plugin-data'

import type { DocumentChange, StoredLayer } from '#core/editor/history/document-change'
import type { Side } from '#core/editor/history/records'
import { orderCanvases } from '#core/editor/pages/folders'

import { flatOutline, outlinePages, restoredPageOutline } from './outline'

/**
 * Merges the page outline item by item once the canvases are back, so undoing one person's folder
 * edit keeps the folders and placements others changed since, and puts the canvases in its order.
 */
export function restorePageOutline(
  graph: SceneGraph,
  change: DocumentChange,
  side: Side,
  staying: ReadonlySet<string>
): void {
  const field = OPEN_PENCIL_PLUGIN_DATA.pageFolders
  const root = graph.getNode(graph.rootId)
  if (!root) return
  const fields = change.updated.find((update) => update.id === root.id)?.fields
  const stored = {
    before: readPluginData(fields?.before.pluginData, field),
    after: readPluginData(fields?.after.pluginData, field)
  }
  const livePages = graph.getPages().map((page) => page.id)
  const internal = new Set(graph.getPages(true).map((page) => page.id))
  for (const id of livePages) internal.delete(id)
  const canvases = (of: Side) =>
    change.children[of]
      .find((list) => list.id === root.id)
      ?.childIds.filter((id) => !internal.has(id))
  if (isEqual(stored.before, stored.after) && !canvases(side)) return

  const live = readPluginData(root.pluginData, field) ?? []
  // Without folders on any side, the canvases' own order is the whole outline.
  if (live.length === 0 && !stored.before && !stored.after) return
  // A side without folders has its pages in the order of its canvases, which is the other side's
  // when the edit did not reorder them.
  const outlineOf = (of: Side, counterpart: Side) =>
    stored[of] ?? flatOutline(canvases(of) ?? outlinePages(stored[counterpart] ?? []))
  const listed = new Set(live.map((item) => item.id))
  const opposite = side === 'before' ? 'after' : 'before'
  const outline = restoredPageOutline({
    // Pages the outline does not list follow at the root.
    live: [...live, ...flatOutline(livePages.filter((id) => !listed.has(id)))],
    recorded: outlineOf(side, opposite),
    other: outlineOf(opposite, side),
    moved: change.movedPageItems,
    staying
  })
  const folders = outline.some((item) => item.name !== undefined) ? outline : undefined
  const pluginData = withPluginData(root.pluginData, field, folders)
  if (!isEqual(pluginData, root.pluginData)) {
    graph.restoreNodeProperties(root.id, { pluginData }, [])
  }
  orderCanvases(graph, outlinePages(outline))
}

/** Layers under `removed` ones that are not removed with them, outermost first. */
function unrecordedChildren(graph: SceneGraph, removed: readonly StoredLayer[]): string[] {
  const removedIds = new Set(removed.map((node) => node.id))
  return removed.flatMap(({ id }) =>
    (graph.getNode(id)?.childIds ?? []).filter((childId) => !removedIds.has(childId))
  )
}

/** The pages among `created` that hold layers someone else put there since, which stay. */
export function pagesInUse(graph: SceneGraph, created: readonly StoredLayer[]): Set<string> {
  const pages = new Set(created.flatMap((node) => (node.type === 'CANVAS' ? [node.id] : [])))
  if (pages.size === 0) return pages
  const used = new Set(unrecordedChildren(graph, created).map((id) => graph.pageOf(id)))
  return new Set([...pages].filter((id) => used.has(id)))
}

/**
 * Deletes the pages a step deletes as they are now, as deleting them by hand does: with layers
 * loaded, drawn, or moved there since, and keeping main components used elsewhere. Returns the
 * recorded layers left to delete, those that were on no deleted page.
 */
export function deletePagesAgain(
  graph: SceneGraph,
  deleted: readonly StoredLayer[]
): StoredLayer[] {
  const pageIds = deleted.flatMap((node) => (node.type === 'CANVAS' ? [node.id] : []))
  if (pageIds.length === 0) return [...deleted]
  const inPages = new Set(pageIds)
  // Parents come first, so a layer's page is known before the layer.
  const elsewhere = deleted.filter(({ id, parentId }) => {
    if (parentId && inPages.has(parentId)) inPages.add(id)
    return !inPages.has(id)
  })
  keepUsedMainComponents(graph, pageIds)
  for (const id of pageIds) graph.deleteNode(id)
  return elsewhere
}
