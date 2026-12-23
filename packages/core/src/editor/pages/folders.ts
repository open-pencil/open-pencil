import type { SceneGraph } from '@open-pencil/scene-graph'
import {
  OPEN_PENCIL_PLUGIN_DATA,
  readPluginData,
  withPluginData
} from '@open-pencil/scene-graph/plugin-data'
import { randomHex } from '@open-pencil/std/random'

import { reportOutlineMove } from '#core/editor/history/page-outline'

export interface PageTreeItem {
  kind: 'page' | 'folder'
  id: string
  name: string
  parentId: string | null
  index: number
  depth: number
}

type Item = Pick<PageTreeItem, 'kind' | 'id' | 'name'>
const field = OPEN_PENCIL_PLUGIN_DATA.pageFolders

// Parents precede their children in the file. Ignore missing/duplicate references and leave
// pages created by other editors at the root. No folder is ever a scene node.
function outline(graph: SceneGraph) {
  const pages = new Map(graph.getPages().map((page) => [page.id, page]))
  const groups = new Map<string | null, Item[]>([[null, []]])
  const root = graph.getNode(graph.rootId)
  if (!root) throw new Error('Missing document')
  const stored = readPluginData(root.pluginData, field) ?? []
  for (const { id, parentId, name } of stored) {
    const siblings = groups.get(parentId)
    if (!siblings) continue
    if (name !== undefined) {
      if (!id.startsWith('folder:') || groups.has(id) || graph.getNode(id) || !name.trim()) continue
      siblings.push({ kind: 'folder', id, name })
      groups.set(id, [])
    } else {
      const page = pages.get(id)
      if (!page) continue
      siblings.push({ kind: 'page', id, name: page.name })
      pages.delete(id)
    }
  }
  for (const page of pages.values())
    children(null).push({ kind: 'page', id: page.id, name: page.name })

  function children(parentId: string | null) {
    const items = groups.get(parentId)
    if (!items)
      throw new Error(`Unknown parent_id: ${parentId}. Use a folder from list_page_tree or null.`)
    return items
  }

  function flatten() {
    const result: PageTreeItem[] = []
    const stack: PageTreeItem[] = []
    function push(parentId: string | null, depth: number) {
      const items = children(parentId)
      for (let index = items.length - 1; index >= 0; index--) {
        stack.push({ ...items[index], parentId, depth, index })
      }
    }
    push(null, 0)
    for (let item = stack.pop(); item; item = stack.pop()) {
      result.push(item)
      if (item.kind === 'folder') push(item.id, item.depth + 1)
    }
    return result
  }

  function locate(id: string, kind?: Item['kind']) {
    for (const [parentId, siblings] of groups) {
      const index = siblings.findIndex((item) => item.id === id && (!kind || kind === item.kind))
      if (index !== -1) return { parentId, siblings, index, item: siblings[index] }
    }
    throw new Error(`Unknown ${kind ?? 'page or folder'}: ${id}. Use an ID from list_page_tree.`)
  }

  function insert(item: Item, parentId: string | null, index?: number) {
    const siblings = children(parentId)
    const at = index ?? siblings.length
    if (!Number.isInteger(at) || at < 0 || at > siblings.length) {
      throw new Error(`Use a sibling index from 0 to ${siblings.length}`)
    }
    siblings.splice(at, 0, item)
  }

  function save() {
    const tree = flatten()
    const data = tree.some((item) => item.kind === 'folder')
      ? tree.map(({ id, parentId, kind, name }) =>
          kind === 'folder' ? { id, parentId, name } : { id, parentId }
        )
      : undefined
    graph.updateNode(graph.rootId, {
      pluginData: withPluginData(root?.pluginData ?? [], field, data)
    })
    orderCanvases(
      graph,
      tree.filter((item) => item.kind === 'page').map((item) => item.id)
    )
  }
  return { flatten, locate, insert, children, save, groups }
}

/**
 * Puts the canvases in the outline's order, which native page navigation and readers unaware of
 * folders follow. Internal canvases keep their slots.
 */
export function orderCanvases(graph: SceneGraph, pageIds: readonly string[]) {
  const root = graph.getNode(graph.rootId)
  if (!root) return
  const present = new Set(root.childIds)
  const visible = pageIds.filter((id) => present.has(id))
  const ids = new Set(visible)
  let next = 0
  const order = root.childIds.map((id) => (ids.has(id) ? visible[next++] : id))
  for (const [index, id] of order.entries()) {
    if (root.childIds[index] !== id) graph.insertChildAt(id, graph.rootId, index)
  }
}

function folderName(name: string) {
  if (!name.trim()) throw new Error('Give the folder a non-empty name')
  return name.trim()
}

export function getPageTree(graph: SceneGraph): PageTreeItem[] {
  return outline(graph).flatten()
}

export function createPageFolder(
  graph: SceneGraph,
  name: string,
  parentId: string | null = null,
  index?: number,
  pageIds: string[] = []
) {
  const tree = outline(graph)
  const id = `folder:${randomHex(16)}`
  const pages: Item[] = []
  for (const pageId of pageIds) {
    const found = tree.locate(pageId, 'page')
    found.siblings.splice(found.index, 1)
    pages.push(found.item)
  }
  tree.groups.set(id, pages)
  tree.insert({ kind: 'folder', id, name: folderName(name) }, parentId, index)
  tree.save()
  return id
}

export function renamePageFolder(graph: SceneGraph, id: string, name: string) {
  const tree = outline(graph)
  tree.locate(id, 'folder').item.name = folderName(name)
  tree.save()
}

export function removePageFolder(graph: SceneGraph, id: string) {
  const tree = outline(graph)
  const { siblings, index, parentId } = tree.locate(id, 'folder')
  tree.groups.set(
    parentId,
    siblings.slice(0, index).concat(tree.children(id), siblings.slice(index + 1))
  )
  tree.save()
}

/**
 * Drops deleted pages from the outline as part of the edit that deleted them, so its undo knows the
 * folder each was in even after someone else rewrote the outline.
 */
export function forgetDeletedPages(graph: SceneGraph) {
  const stored = readPluginData(graph.getNode(graph.rootId)?.pluginData, field)
  if (stored?.some((item) => item.name === undefined && !graph.getNode(item.id))) {
    outline(graph).save()
  }
}

export function movePageItem(
  graph: SceneGraph,
  id: string,
  parentId: string | null,
  index?: number
) {
  const tree = outline(graph)
  const found = tree.locate(id)
  for (
    let ancestor = parentId;
    ancestor !== null;
    ancestor = tree.locate(ancestor, 'folder').parentId
  ) {
    if (ancestor === id) throw new Error('Choose a parent_id outside the folder being moved')
  }
  found.siblings.splice(found.index, 1)
  tree.insert(found.item, parentId, index)
  tree.save()
  reportOutlineMove(graph, id)
}
