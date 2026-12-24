import type { SceneGraph } from '@open-pencil/scene-graph'

import type { RenameBatch, StoredLayer } from './document-change'
import type { Side } from './records'

export function renamesTo(
  renames: readonly RenameBatch[],
  side: Side
): ReadonlyMap<string, string>[] {
  if (side === 'after') {
    return renames.map((batch) => new Map(batch))
  }
  return renames.toReversed().map((batch) => new Map(batch.map(([from, to]) => [to, from])))
}

export function carryChildren(
  graph: SceneGraph,
  removed: readonly StoredLayer[],
  restored: readonly StoredLayer[],
  renames: readonly ReadonlyMap<string, string>[]
): ReadonlyMap<string, readonly string[]> {
  const carried = new Map<string, string[]>()
  if (renames.length === 0) {
    return carried
  }
  const removedIds = new Set(removed.map(({ id }) => id))
  const restoredIds = new Set(restored.map(({ id }) => id))
  for (const { id } of removed) {
    const successor = renames.reduce((current, batch) => batch.get(current) ?? current, id)
    const target = restoredIds.has(successor) ? graph.getNode(successor) : undefined
    const children = (graph.getNode(id)?.childIds ?? []).filter((child) => !removedIds.has(child))
    if (!target || children.length === 0) {
      continue
    }
    for (const child of children) {
      graph.insertChildAt(child, target.id, target.childIds.length)
    }
    carried.set(target.id, children)
  }
  return carried
}
