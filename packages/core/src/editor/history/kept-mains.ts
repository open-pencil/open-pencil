import { pick } from 'es-toolkit/object'

import type { SceneGraph, SceneNode } from '@open-pencil/scene-graph'
import { TRANSFORM_FIELDS } from '@open-pencil/scene-graph/fields'
import { keepUsedMainComponents } from '@open-pencil/scene-graph/instances'
import { createDefaultNode } from '@open-pencil/scene-graph/node-defaults'

import type { LayerUpdate, StoredLayer } from './document-change'

function isInternalPage(node: SceneNode): boolean {
  return node.type === 'CANVAS' && node.internalOnly
}

/** Whether a layer is in a deleted main component kept for its instances, or the page of those. */
export function isKept(graph: SceneGraph, id: string): boolean {
  const isKeptRoot = (node: SceneNode) => node.deletedFrom.length > 0 || isInternalPage(node)
  return graph.closest(id, isKeptRoot) !== undefined
}

/**
 * Whether a layer a step brings back never went: it is in one of the step's main components, which
 * stayed for an instance, or it is the page that keeps those.
 */
export function neverWent(
  graph: SceneGraph,
  id: string,
  restoredIds: ReadonlySet<string>
): boolean {
  const isRestoredMain = ({ type, id: mainId }: SceneNode) =>
    (type === 'COMPONENT' || type === 'COMPONENT_SET') && restoredIds.has(mainId)
  const node = graph.getNode(id)
  return node !== undefined && (isInternalPage(node) || !!graph.closest(id, isRestoredMain))
}

/** Main components made around layers that go back into the document and leave them empty. */
function mainsAroundOthers(
  graph: SceneGraph,
  leaving: readonly StoredLayer[],
  leavingIds: ReadonlySet<string>
): string[] {
  return leaving
    .filter(({ childIds }) => childIds.some((child) => !leavingIds.has(child)))
    .flatMap(({ id }) => graph.closest(id, (node) => node.type === 'COMPONENT')?.id ?? [])
}

/**
 * Moves the main components among `leaving` that an instance staying in the document uses to the
 * internal page, as deleting them does. Returns the layers that must not be deleted: those, all
 * inside them, and the internal page while it holds anything that stays.
 */
export function keepNeededLayers(
  graph: SceneGraph,
  leaving: readonly StoredLayer[],
  updated: readonly LayerUpdate[]
): ReadonlySet<string> {
  const leavingIds = new Set(leaving.map(({ id }) => id))
  const relinked = updated.filter(({ fields }) => fields && 'componentId' in fields.after)
  const going = new Set([...leavingIds, ...relinked.map(({ id }) => id)])
  for (const id of mainsAroundOthers(graph, leaving, leavingIds)) {
    going.delete(id)
  }
  const needed = new Set(keepUsedMainComponents(graph, [...leavingIds], going))
  for (const id of leavingIds) {
    const node = graph.getNode(id)
    const holdsOthers = node?.childIds.some((child) => needed.has(child) || !leavingIds.has(child))
    if (node && isInternalPage(node) && holdsOthers) {
      needed.add(id)
    }
  }
  return needed
}

/** Puts a kept main component back where `stored` has it; its child list restores the order. */
export function bringBackKeptMain(graph: SceneGraph, stored: StoredLayer): void {
  const isMain = graph.getNode(stored.id)?.deletedFrom.length
  if (!isMain || !stored.parentId || !graph.getNode(stored.parentId)) {
    return
  }
  const fields = createDefaultNode(() => stored.id, stored.type, structuredClone(stored))
  graph.insertChildAt(stored.id, stored.parentId, Infinity)
  graph.updateNode(stored.id, pick(fields, [...TRANSFORM_FIELDS, 'deletedFrom']))
}
