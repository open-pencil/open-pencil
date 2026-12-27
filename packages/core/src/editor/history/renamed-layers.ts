import { intersection, isEqual } from 'es-toolkit'

import type { SceneGraph } from '@open-pencil/scene-graph'
import { ownsSlotContent, slotScope } from '@open-pencil/scene-graph/slots'

import type { ChildList, RenameBatch, StoredLayer } from './document-change'
import type { Side } from './records'

type Renames = readonly ReadonlyMap<string, string>[]

export interface CarriedLayer {
  previousId: string
  id: string
  liveOrder: readonly string[]
}

export function renamesTo(renames: readonly RenameBatch[], side: Side): Renames {
  if (side === 'after') {
    return renames.map((batch) => new Map(batch))
  }
  return renames.toReversed().map((batch) => new Map(batch.map(([from, to]) => [to, from])))
}

function renamedId(renames: Renames, id: string): string {
  return renames.reduce((current, batch) => batch.get(current) ?? current, id)
}

export function carryChildren(
  graph: SceneGraph,
  removed: readonly StoredLayer[],
  restored: readonly StoredLayer[],
  renames: Renames
): CarriedLayer[] {
  if (renames.length === 0) {
    return []
  }
  const removedIds = new Set(removed.map(({ id }) => id))
  const restoredIds = new Set(restored.map(({ id }) => id))
  return removed.flatMap(({ id: previousId }) => {
    const id = renamedId(renames, previousId)
    const target = restoredIds.has(id) ? graph.getNode(id) : undefined
    const children = [...(graph.getNode(previousId)?.childIds ?? [])]
    if (!target || children.length === 0) {
      return []
    }
    for (const child of children.filter((childId) => !removedIds.has(childId))) {
      graph.insertChildAt(child, id, target.childIds.length)
    }
    return [{ previousId, id, liveOrder: children.map((child) => renamedId(renames, child)) }]
  })
}

function ownsChildOrder(graph: SceneGraph, id: string): boolean {
  const scope = slotScope(graph, id)
  return (
    scope.kind === 'free' ||
    (scope.kind === 'slot' && ownsSlotContent(graph, scope.frame, scope.propertyId))
  )
}

function childIdsByParent(lists: readonly ChildList[]): ReadonlyMap<string, readonly string[]> {
  return new Map(lists.map(({ id, childIds }) => [id, childIds]))
}

function reorderChildren(graph: SceneGraph, id: string, order: readonly string[]): void {
  const children = [...(graph.getNode(id)?.childIds ?? [])]
  const present = intersection(order, children)
  const ordered = new Set(present)
  const inOrder = present.values()
  for (const [index, child] of children.entries()) {
    const next = ordered.has(child) ? inOrder.next().value : child
    if (next !== undefined && graph.getNode(id)?.childIds[index] !== next) {
      graph.insertChildAt(next, id, index)
    }
  }
}

function withMissing(order: readonly string[], recorded: readonly string[]): string[] {
  const merged = [...order]
  for (const [index, child] of recorded.entries()) {
    if (merged.includes(child)) {
      continue
    }
    const anchor = recorded.slice(0, index).findLast((sibling) => merged.includes(sibling))
    merged.splice(anchor === undefined ? 0 : merged.indexOf(anchor) + 1, 0, child)
  }
  return merged
}

export function keepLiveOrder(
  graph: SceneGraph,
  carried: readonly CarriedLayer[],
  children: Record<Side, readonly ChildList[]>,
  renames: Renames,
  side: Side
): void {
  if (carried.length === 0) {
    return
  }
  const recordedLists = childIdsByParent(children[side])
  const previousLists = childIdsByParent(children[side === 'before' ? 'after' : 'before'])
  for (const { previousId, id, liveOrder } of carried) {
    const recorded = recordedLists.get(id) ?? []
    const previous = (previousLists.get(previousId) ?? []).map((child) => renamedId(renames, child))
    const stepKeptOrder = isEqual(
      intersection(recorded, previous),
      intersection(previous, recorded)
    )
    if (stepKeptOrder && ownsChildOrder(graph, id)) {
      reorderChildren(graph, id, withMissing(liveOrder, recorded))
    }
  }
}
