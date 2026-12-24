import { isEqual } from 'es-toolkit'

import type { SceneGraph } from '@open-pencil/scene-graph'
import type { OPEN_PENCIL_PLUGIN_DATA } from '@open-pencil/scene-graph/plugin-data'

export type PageOutline = NonNullable<ReturnType<typeof OPEN_PENCIL_PLUGIN_DATA.pageFolders.decode>>
type Item = PageOutline[number]
type Parent = string | null

/** The page outline now, listing every page there is, and on each side of an edit. */
export interface OutlineStates {
  live: PageOutline
  recorded: PageOutline
  other: PageOutline
  /** The items the edit moved, which their order alone cannot always tell. */
  moved?: readonly string[]
  /** Pages the edit added that stay on both sides, where they are now. */
  staying?: ReadonlySet<string>
}

const moveListeners = new WeakMap<SceneGraph, Set<(id: string) => void>>()

/** Tells edits being recorded on `graph` that a page or folder was moved in the outline. */
export function reportOutlineMove(graph: SceneGraph, id: string): void {
  for (const listener of moveListeners.get(graph) ?? []) listener(id)
}

/** Calls `listener` with each item moved in the outline of `graph`, until the returned call. */
export function onOutlineMove(graph: SceneGraph, listener: (id: string) => void): () => void {
  const listeners = moveListeners.get(graph) ?? new Set()
  moveListeners.set(graph, listeners.add(listener))
  return () => listeners.delete(listener)
}

function byId(outline: PageOutline): Map<string, Item> {
  return new Map(outline.map((item) => [item.id, item]))
}

function siblingsByParent(outline: Iterable<Item>): Map<Parent, string[]> {
  const siblings = new Map<Parent, string[]>()
  for (const { id, parentId } of outline) {
    const group = siblings.get(parentId)
    if (group) group.push(id)
    else siblings.set(parentId, [id])
  }
  return siblings
}

/** The pages of an outline, in its order. */
export function outlinePages(outline: PageOutline): string[] {
  return outline.flatMap((item) => (item.name === undefined ? [item.id] : []))
}

/** The outline of a document without folders: its pages at the root, in the order given. */
export function flatOutline(pageIds: readonly string[]): PageOutline {
  return pageIds.map((id) => ({ id, parentId: null }))
}

/**
 * The siblings an edit reordered: those it is known to have moved when they explain the new order,
 * else the one whose move does, else all of them.
 */
function reordered(
  from: readonly string[],
  to: readonly string[],
  moved: ReadonlySet<string>
): readonly string[] {
  if (isEqual(from, to)) return []
  const explains = (ids: ReadonlySet<string>) =>
    isEqual(
      from.filter((id) => !ids.has(id)),
      to.filter((id) => !ids.has(id))
    )
  if (explains(moved)) return to.filter((id) => moved.has(id))
  const single = to.find((id) => explains(new Set([id])))
  return single === undefined ? to : [single]
}

/** Items the edit added, reparented, or reordered, seen from the other side of it. */
function placedItems(
  recorded: Map<string, Item>,
  other: Map<string, Item>,
  moved: ReadonlySet<string>
): Set<string> {
  const placed = new Set<string>()
  const stayed = (item: Item) => other.get(item.id)?.parentId === item.parentId
  for (const item of recorded.values()) if (!stayed(item)) placed.add(item.id)
  const before = siblingsByParent(
    [...other.values()].filter((item) => recorded.get(item.id)?.parentId === item.parentId)
  )
  const after = siblingsByParent([...recorded.values()].filter(stayed))
  for (const [parentId, ids] of after) {
    for (const id of reordered(before.get(parentId) ?? [], ids, moved)) placed.add(id)
  }
  return placed
}

/**
 * The outline once an edit is undone or redone: only the folders and pages the edit added, removed,
 * renamed, or moved change, so what someone else did to the rest since stays.
 */
export function restoredPageOutline(states: OutlineStates): PageOutline {
  const recorded = byId(states.recorded)
  const other = byId(states.other)
  const items = byId(states.live)
  const siblings = siblingsByParent(items.values())
  const recordedSiblings = siblingsByParent(recorded.values())
  const childrenOf = (parentId: Parent) => {
    const group = siblings.get(parentId) ?? []
    siblings.set(parentId, group)
    return group
  }

  function isInside(id: Parent, ancestor: string): boolean {
    const seen = new Set<string>()
    for (let at = id; at !== null && !seen.has(at); at = items.get(at)?.parentId ?? null) {
      if (at === ancestor) return true
      seen.add(at)
    }
    return false
  }

  function detach(id: string) {
    const current = items.get(id)
    if (!current) return
    const group = childrenOf(current.parentId)
    const index = group.indexOf(id)
    if (index !== -1) group.splice(index, 1)
  }

  function place(item: Item) {
    // A page or folder someone else removed since stays removed; a folder the edit removed
    // comes back.
    if (!items.has(item.id) && (item.name === undefined || other.has(item.id))) return
    const parentId = item.parentId !== null && items.has(item.parentId) ? item.parentId : null
    // Someone else has put the destination inside this folder since.
    if (isInside(parentId, item.id)) return
    detach(item.id)
    const group = childrenOf(parentId)
    const listed = recordedSiblings.get(item.parentId) ?? []
    const anchor = listed.slice(0, listed.indexOf(item.id)).findLast((id) => group.includes(id))
    group.splice(anchor === undefined ? 0 : group.indexOf(anchor) + 1, 0, item.id)
    items.set(item.id, { ...(items.get(item.id) ?? item), parentId })
  }

  function remove(id: string) {
    const item = items.get(id)
    if (!item) return
    // What someone else put in the folder since takes its place.
    const kept = childrenOf(id)
    siblings.set(
      item.parentId,
      childrenOf(item.parentId).flatMap((sibling) => (sibling === id ? kept : [sibling]))
    )
    for (const childId of kept) {
      const child = items.get(childId)
      if (child) items.set(childId, { ...child, parentId: item.parentId })
    }
    siblings.delete(id)
    items.delete(id)
  }

  const placed = placedItems(recorded, other, new Set(states.moved))
  for (const item of recorded.values())
    if (placed.has(item.id) && !states.staying?.has(item.id)) place(item)
  for (const id of other.keys()) if (!recorded.has(id) && !states.staying?.has(id)) remove(id)
  for (const { id, name } of recorded.values()) {
    const item = items.get(id)
    const was = other.get(id)
    if (item && was && was.name !== name) items.set(id, { ...item, name })
  }

  const outline: PageOutline = []
  const stack = childrenOf(null).toReversed()
  for (let id = stack.pop(); id !== undefined; id = stack.pop()) {
    const item = items.get(id)
    if (item) outline.push(item)
    for (const child of childrenOf(id).toReversed()) stack.push(child)
  }
  return outline
}
