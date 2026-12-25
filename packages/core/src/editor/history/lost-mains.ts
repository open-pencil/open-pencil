import { uniq } from 'es-toolkit'

import type { SceneGraph, SceneNode } from '@open-pencil/scene-graph'
import { instanceMainComponent, isInstanceLayerId } from '@open-pencil/scene-graph/instances'

import { syncComponentsHolding } from '#core/editor/components/sync'

import type { DocumentChange } from './document-change'
import { isOutdatedCopy } from './outdated-copies'
import type { Side } from './records'
import { collectSubtrees } from './subtree'

/**
 * Main components a step takes apart rather than removes whole: ones that turn back into a frame,
 * and ones made around layers that were there before, which go back to their places.
 */
function mainsTakenApart(graph: SceneGraph, change: DocumentChange, side: Side): string[] {
  const leaving = side === 'before' ? change.created : change.deleted
  const leavingIds = new Set(leaving.map(({ id }) => id))
  const isLeavingMain = ({ id, type }: SceneNode) => type === 'COMPONENT' && leavingIds.has(id)
  const around = leaving
    .filter(({ childIds }) => childIds.some((child) => !leavingIds.has(child)))
    .flatMap(({ id }) => graph.closest(id, isLeavingMain)?.id ?? [])
  const converted = change.updated
    .filter(({ fields }) => fields?.[side].type && fields[side].type !== 'COMPONENT')
    .flatMap(({ id }) => (graph.getNode(id)?.type === 'COMPONENT' ? [id] : []))
  return uniq([...around, ...converted])
}

/**
 * Detaches instances until `findInstances` has no more. A copy inside another instance follows the
 * layer it copies; only one that still has no main after that detaches the instance around it.
 */
function detachAll(graph: SceneGraph, findInstances: () => SceneNode[]): void {
  for (let found = findInstances(); found.length > 0; found = findInstances()) {
    const own = found.filter(({ id }) => !isInstanceLayerId(id))
    const detached = (own.length > 0 ? own : found.slice(0, 1)).flatMap(
      ({ id }) => graph.detachInstance(id) ?? []
    )
    if (detached.length === 0) {
      return
    }
    syncComponentsHolding(
      graph,
      detached.map(({ id }) => id)
    )
  }
}

/**
 * Detaches the instances that stay when a step takes their main component apart, as Figma does,
 * while the main still has the contents they keep.
 */
export function detachFromMainsTakenApart(
  graph: SceneGraph,
  change: DocumentChange,
  side: Side
): void {
  const mainIds = mainsTakenApart(graph, change, side)
  if (mainIds.length === 0) {
    return
  }
  const leaving = side === 'before' ? change.created : change.deleted
  const relinked = change.updated.filter(({ fields }) => fields && 'componentId' in fields.after)
  const goingIds = new Set([...leaving, ...relinked].map(({ id }) => id))
  const stays = (user: SceneNode) =>
    !isOutdatedCopy(graph, user) && !graph.closest(user.id, (node) => goingIds.has(node.id))
  detachAll(graph, () => mainIds.flatMap((id) => graph.getInstances(id)).filter(stays))
}

/** Detaches the instances a step brought back whose main component is gone since. */
export function detachFromMissingMains(
  graph: SceneGraph,
  change: DocumentChange,
  side: Side
): void {
  const restored = side === 'before' ? change.deleted : change.created
  const placed = restored.filter(({ id, type }) => type === 'INSTANCE' && !isInstanceLayerId(id))
  const placedLayers = () =>
    collectSubtrees(
      graph,
      placed.map(({ id }) => id)
    )
  const lacksMain = (node: SceneNode) =>
    node.type === 'INSTANCE' && node.componentId !== null && !instanceMainComponent(graph, node)
  detachAll(graph, () => placedLayers().filter(lacksMain))
}

/**
 * What undo or redo of `change` replays: all of it but swaps and detaches of a layer that was
 * detached since, or that would come back as an instance of a main component gone since. Those
 * leave the layer and its contents as they are.
 */
export function withoutLostInstances(
  graph: SceneGraph,
  change: DocumentChange,
  side: Side
): DocumentChange {
  const other = side === 'before' ? 'after' : 'before'
  const restored = side === 'before' ? change.deleted : change.created
  const returningIds = new Set([...restored, ...change.updated].map(({ id }) => id))
  const isGone = (mainId: string) => {
    const type = graph.getNode(mainId)?.type
    return type !== 'COMPONENT' && type !== 'INSTANCE' && !returningIds.has(mainId)
  }
  const lost = change.updated.filter(({ id, fields }) => {
    const live = graph.getNode(id)
    if (!live || !fields || !('componentId' in fields.after)) {
      return false
    }
    const mainId = fields[side].componentId
    const wasDetached = fields[other].componentId && live.type !== 'INSTANCE'
    return wasDetached || (mainId && isGone(mainId))
  })
  if (lost.length === 0) {
    return change
  }
  const lostIds = new Set(lost.map(({ id }) => id))
  for (const { id, parentId } of [...change.created, ...change.deleted]) {
    if (parentId && lostIds.has(parentId)) {
      lostIds.add(id)
    }
  }
  const others = <T extends { id: string }>(layers: T[]) =>
    layers.filter(({ id }) => !lostIds.has(id))
  return {
    ...change,
    created: others(change.created),
    deleted: others(change.deleted),
    updated: others(change.updated),
    children: { before: others(change.children.before), after: others(change.children.after) }
  }
}
