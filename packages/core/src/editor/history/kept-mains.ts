import { pick } from 'es-toolkit/object'

import type { SceneGraph, SceneNode } from '@open-pencil/scene-graph'
import { TRANSFORM_FIELDS } from '@open-pencil/scene-graph/fields'
import { keepUsedMainComponents } from '@open-pencil/scene-graph/instances'
import { createDefaultNode } from '@open-pencil/scene-graph/node-defaults'

import type { LayerUpdate, StoredLayer } from './document-change'
import { isOutdatedCopy } from './outdated-copies'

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
  restored: readonly StoredLayer[]
): boolean {
  const isRestoredMain = ({ type, id: mainId, deletedFrom }: SceneNode) =>
    (type === 'COMPONENT' || type === 'COMPONENT_SET') &&
    restored.some((layer) => layer.id === mainId && (layer.type === type || deletedFrom.length > 0))
  const node = graph.getNode(id)
  return node !== undefined && (isInternalPage(node) || !!graph.closest(id, isRestoredMain))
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
  for (const { id } of leaving) {
    for (const user of graph.getInstances(id)) {
      if (isOutdatedCopy(graph, user)) {
        going.add(user.id)
      }
    }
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
  // Keeping a variant may hand it the properties of the set it leaves.
  const isVariant = graph.getNode(stored.parentId)?.type === 'COMPONENT_SET'
  const fields = createDefaultNode(() => stored.id, stored.type, structuredClone(stored))
  graph.insertChildAt(stored.id, stored.parentId, Infinity)
  graph.updateNode(stored.id, {
    ...pick(fields, [...TRANSFORM_FIELDS, 'deletedFrom']),
    ...(isVariant ? pick(fields, ['componentPropertyDefinitions']) : {})
  })
}
