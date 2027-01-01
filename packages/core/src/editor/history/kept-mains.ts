import { pick } from 'es-toolkit/object'

import type { SceneGraph, SceneNode } from '@open-pencil/scene-graph'
import { TRANSFORM_FIELDS } from '@open-pencil/scene-graph/fields'
import {
  findInstanceAncestor,
  keepUsedMainComponents,
  usedMainComponents
} from '@open-pencil/scene-graph/instances'
import { createDefaultNode } from '@open-pencil/scene-graph/node-defaults'
import { isOwnedSlotContent } from '@open-pencil/scene-graph/slots'

import type { LayerUpdate, StoredLayer } from './document-change'
import { isOutdatedCopy } from './outdated-copies'

function isInternalPage(node: SceneNode): boolean {
  return node.type === 'CANVAS' && node.internalOnly
}

/** An edit racing the undo that hid a component can clear its `deletedFrom`; the page still tells. */
function isHidden(graph: SceneGraph, node: SceneNode): boolean {
  const parent = node.parentId ? graph.getNode(node.parentId) : undefined
  return node.deletedFrom.length > 0 || (parent !== undefined && isInternalPage(parent))
}

/** Whether a layer is in a deleted main component kept for its instances, or the page of those. */
export function isKept(graph: SceneGraph, id: string): boolean {
  const isKeptRoot = (node: SceneNode) => node.deletedFrom.length > 0 || isInternalPage(node)
  return graph.closest(id, isKeptRoot) !== undefined
}

/** What a step finds of the layers it brings back that are in the document already. */
export interface KeptContents {
  /** Main components that never went, and all the step has inside them, still there or not. */
  ids: ReadonlySet<string>
  /** Those of them that stay where they are now, or gone. */
  settledIds: ReadonlySet<string>
  /** Layers that are not the step's, though they have the id of one. */
  takenIds: readonly string[]
}

/**
 * Finds the layers a step would bring back in main components kept for an instance, or that
 * someone took out of one since. Only a hidden component goes back to its place; what is inside it
 * is as people left it. A component in sight again counts as the step's when an instance uses it
 * or it holds a layer of the step, as its id alone could be another's. `restored` lists parents
 * first.
 */
export function keptContents(graph: SceneGraph, restored: readonly StoredLayer[]): KeptContents {
  const childIdsById = new Map(restored.map(({ id, childIds }) => [id, childIds]))
  const isUsed = (node: SceneNode) =>
    [node, ...graph.getChildren(node.id)].some(({ id }) => graph.getInstances(id).length > 0)
  const isKeptMain = (node: SceneNode) => {
    const childIds = childIdsById.get(node.id)
    return (
      childIds !== undefined &&
      (isHidden(graph, node) ||
        ((node.type === 'COMPONENT' || node.type === 'COMPONENT_SET') &&
          (isUsed(node) || node.childIds.some((id) => childIds.includes(id)))))
    )
  }
  const ids = new Set<string>()
  const settledIds = new Set<string>()
  const takenIds: string[] = []
  for (const { id, type, parentId } of restored) {
    const live = graph.getNode(id)
    const wasInside = parentId !== null && ids.has(parentId)
    if (type === 'CANVAS' && live?.type === 'CANVAS') {
      continue
    }
    if (wasInside || graph.closest(id, isKeptMain)) {
      ids.add(id)
      if (wasInside || !live || !isHidden(graph, live)) {
        settledIds.add(id)
      }
    } else if (live) {
      takenIds.push(id)
    }
  }
  return { ids, settledIds, takenIds }
}

/**
 * `leaving` without the layers inside main components that stay for an instance, and those the
 * step made there that someone moved out since. An instance among them keeps its main in turn.
 */
function outsideUsedMains(
  graph: SceneGraph,
  leaving: readonly StoredLayer[],
  replaced: ReadonlySet<string>
): readonly StoredLayer[] {
  const leavingIds = leaving.map(({ id }) => id)
  const goingIds = new Set([...leavingIds, ...replaced])
  const used = new Set(usedMainComponents(graph, leavingIds, goingIds).map(({ id }) => id))
  const isInsideUsed = (id: string) => {
    const parentId = graph.getNode(id)?.parentId
    return parentId ? graph.closest(parentId, (node) => used.has(node.id)) !== undefined : false
  }
  const staying = new Set<string>()
  for (const { id, parentId } of leaving) {
    const wasInside = parentId !== null && (used.has(parentId) || staying.has(parentId))
    if (wasInside || isInsideUsed(id)) {
      staying.add(id)
    }
  }
  if (staying.size === 0) {
    return leaving
  }
  const others = leaving.filter(({ id }) => !staying.has(id))
  return outsideUsedMains(graph, others, replaced)
}

/**
 * Moves the main components among `leaving` that an instance staying in the document uses to the
 * internal page, as deleting them does. Returns the layers that must not be deleted: those, all
 * inside them, what the step made there and someone moved out since, and a page while it holds
 * anything that stays, as no layer shows outside a page.
 */
export function keepNeededLayers(
  graph: SceneGraph,
  leaving: readonly StoredLayer[],
  updated: readonly LayerUpdate[]
): ReadonlySet<string> {
  const leavingIds = new Set(leaving.map(({ id }) => id))
  const relinked = updated.filter(({ fields }) => fields && 'componentId' in fields.after)
  const outdated = leaving
    .flatMap(({ id }) => graph.getInstances(id))
    .filter((user) => isOutdatedCopy(graph, user))
  const replaced = new Set([...relinked, ...outdated].map(({ id }) => id))
  const others = outsideUsedMains(graph, leaving, replaced)
  const goingIds = new Set(others.map(({ id }) => id))
  const needed = new Set([
    ...[...leavingIds].filter((id) => !goingIds.has(id)),
    ...keepUsedMainComponents(graph, [...goingIds], new Set([...goingIds, ...replaced]))
  ])
  const removedIds = new Set([...leavingIds].filter((id) => !needed.has(id)))
  for (const { id, type } of leaving) {
    if (type === 'CANVAS' && graph.getNode(id) && holdsStayingLayers(graph, id, removedIds)) {
      needed.add(id)
    }
  }
  return needed
}

function goesWithItsInstance(graph: SceneGraph, node: SceneNode): boolean {
  const isInInstance = node.parentId !== null && findInstanceAncestor(graph, node.parentId)
  return Boolean(isInInstance) && !isOwnedSlotContent(graph, node)
}

function holdsStayingLayers(
  graph: SceneGraph,
  parentId: string,
  goingIds: ReadonlySet<string>
): boolean {
  return graph
    .flattenTree(parentId)
    .some(({ node }) => !goingIds.has(node.id) && !goesWithItsInstance(graph, node))
}

/** Puts a kept main component back where `stored` has it; its child list restores the order. */
export function bringBackKeptMain(graph: SceneGraph, stored: StoredLayer): void {
  const main = graph.getNode(stored.id)
  if (!main || !isHidden(graph, main) || !stored.parentId || !graph.getNode(stored.parentId)) {
    return
  }
  const mayHoldPropertiesOfItsSet = graph.getNode(stored.parentId)?.type === 'COMPONENT_SET'
  const fields = createDefaultNode(() => stored.id, stored.type, structuredClone(stored))
  graph.insertChildAt(stored.id, stored.parentId, Infinity)
  graph.updateNode(stored.id, {
    ...pick(fields, [...TRANSFORM_FIELDS, 'deletedFrom']),
    ...(mayHoldPropertiesOfItsSet ? pick(fields, ['componentPropertyDefinitions']) : {})
  })
}
