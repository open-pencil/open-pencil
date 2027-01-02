import * as v from 'valibot'

import type { OPEN_PENCIL_PLUGIN_DATA } from '@open-pencil/scene-graph/plugin-data'
import { compareCodeUnits } from '@open-pencil/std/strings'

import { writeChanges, type YRecords } from '../records'

type PageItems = NonNullable<ReturnType<typeof OPEN_PENCIL_PLUGIN_DATA.pageFolders.decode>>
const itemSchema = v.object({
  parentId: v.nullable(v.string()),
  name: v.optional(v.string()),
  index: v.pipe(v.number(), v.safeInteger(), v.minValue(0))
})
type Item = v.InferOutput<typeof itemSchema>

function recordsOf(records: YRecords) {
  const items = new Map<string, Item>()
  for (const [id, record] of records) {
    const result = v.safeParse(itemSchema, record.toJSON())
    if (result.success) items.set(id, result.output)
  }
  return items
}

/** Attach in-transit pages to surviving neighbours, not absolute indices. Walk the old
 * preorder so a removed folder's children occupy the slot it left in its parent. */
function mergePending(previous: Map<string, Item>, outline: PageItems, deletedPage?: string) {
  const known = new Map(outline.map((item) => [item.id, item]))
  const pending = [...previous].some(
    ([id, item]) => item.name === undefined && id !== deletedPage && !known.has(id)
  )
  if (!pending) return outline

  const promoted = new Map<string, string | null>()
  const waiting = new Map<string | null, PageItems>()
  const before = new Map<string, PageItems>()
  for (const item of resolvedOutline(previous)) {
    const { id, name } = item
    if (id === deletedPage) continue
    const parentId =
      item.parentId === null || known.has(item.parentId)
        ? item.parentId
        : (promoted.get(item.parentId) ?? null)
    const current = known.get(id)
    if (!current) {
      if (name !== undefined) {
        promoted.set(id, parentId)
        continue
      }
      const group = waiting.get(parentId) ?? []
      group.push({ id, parentId })
      waiting.set(parentId, group)
    } else if (current.parentId === parentId) {
      const group = waiting.get(parentId)
      if (group) before.set(id, group)
      waiting.delete(parentId)
    }
  }
  // writePageItems counts siblings independently for each parent. The pages without a
  // surviving right neighbour go last in their own parent, even in an otherwise empty folder.
  const merged: PageItems = []
  for (const item of outline) {
    for (const page of before.get(item.id) ?? []) merged.push(page)
    merged.push(item)
  }
  for (const group of waiting.values()) for (const page of group) merged.push(page)
  return merged
}

/** Compare against actual room indices: concurrent inserts can share an index in the room. */
export function writePageItems(records: YRecords, outline: PageItems, deletedPage?: string) {
  const previous = recordsOf(records)
  const merged = mergePending(previous, outline, deletedPage)
  const items = new Map<string, Item>()
  const counts = new Map<string | null, number>()
  for (const { id, parentId, name } of merged) {
    const index = counts.get(parentId) ?? 0
    counts.set(parentId, index + 1)
    items.set(id, { parentId, name, index })
  }
  writeChanges(records, items, previous)
  return merged !== outline
}

/** Rebuild file preorder without depending on the order in which updates reached this peer. */
export function readPageItems(records: YRecords): PageItems {
  return resolvedOutline(recordsOf(records))
}

function resolvedOutline(items: Map<string, Item>): PageItems {
  // Push siblings in reverse order so the first one is popped first.
  const ordered = [...items].sort(
    ([a, left], [b, right]) => right.index - left.index || compareCodeUnits(b, a)
  )
  const resolved = new Set<string>()
  const detached = new Set<string>()
  // Concurrent moves can form a cycle. Walk from stable ids and detach the closing edge;
  // a child whose parent was deleted concurrently likewise becomes a root item.
  for (const [id] of ordered) {
    const path = new Set<string>()
    let current = id
    while (!resolved.has(current)) {
      const item = items.get(current)
      if (!item || item.parentId === null) break
      path.add(current)
      if (path.has(item.parentId) || items.get(item.parentId)?.name === undefined) {
        detached.add(current)
        break
      }
      current = item.parentId
    }
    for (const visited of path) resolved.add(visited)
  }

  const children = new Map<string | null, PageItems>()
  for (const [id, { parentId: parent, name }] of ordered) {
    const parentId = detached.has(id) ? null : parent
    const siblings = children.get(parentId) ?? []
    siblings.push(name === undefined ? { id, parentId } : { id, parentId, name })
    children.set(parentId, siblings)
  }
  const outline: PageItems = []
  const stack = children.get(null) ?? []
  for (let item = stack.pop(); item; item = stack.pop()) {
    outline.push(item)
    for (const child of children.get(item.id) ?? []) stack.push(child)
  }
  return outline
}
