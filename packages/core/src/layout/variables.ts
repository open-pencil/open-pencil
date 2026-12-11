import { omit } from 'es-toolkit'

import type { SceneGraph, SceneNode } from '@open-pencil/scene-graph'
import type { Size } from '@open-pencil/scene-graph/primitives'
import {
  collectResizeDescendants,
  computeConstrainedResizeChanges
} from '@open-pencil/scene-graph/resize'
import {
  reconcileVariableBindingUpdates,
  type BindingScope
} from '@open-pencil/scene-graph/variables'

import { computeLayout, computeSubtreeLayouts } from '#core/layout'
import { textAutoResizeChanges } from '#core/layout/text/auto-resize'

/**
 * Binding evaluation is derived work, not an additional history entry. The scope names what
 * changed, so only the layers that change can reach are resolved and laid out again.
 */
export function reconcileVariableLayouts(graph: SceneGraph, scope: BindingScope): void {
  const { updates, sizesBefore } = bindingUpdatesWithSizesBefore(graph, scope)
  if (updates.size === 0) {
    return
  }
  graph.withLayoutMutations(() => {
    resizeAutoResizingText(graph, updates)
    placeLayersOfResized(graph, updates, sizesBefore)
    layOutChangedLayers(graph, new Set(updates.keys()))
  })
}

function bindingUpdatesWithSizesBefore(graph: SceneGraph, scope: BindingScope) {
  const sizesBefore = new Map<string, Size>()
  const stopObserving = graph.observeNodeChanges({
    before: (node) => {
      if (!sizesBefore.has(node.id)) {
        sizesBefore.set(node.id, { width: node.width, height: node.height })
      }
    },
    created: () => undefined
  })
  try {
    return { updates: reconcileVariableBindingUpdates(graph, scope), sizesBefore }
  } finally {
    stopObserving()
  }
}

/**
 * Places the layers of each layer a binding resized by their constraints, as a resize by hand
 * does. A resized layer inside another is placed in it and places its own layers from the size
 * its binding changed; a value a binding wrote stays.
 */
function placeLayersOfResized(
  graph: SceneGraph,
  updates: ReadonlyMap<string, Partial<SceneNode>>,
  sizesBefore: ReadonlyMap<string, Size>
): void {
  const resized = resizedByBindings(graph, updates, sizesBefore)
  for (const [id, before] of resized) {
    const node = graph.getNode(id)
    const descendants = collectResizeDescendants(graph, id)
    if (!node || !descendants) {
      continue
    }
    const placedHere = new Map(
      [...descendants].filter(([layerId]) => nearestResizedAbove(graph, layerId, resized) === id)
    )
    const changes = computeConstrainedResizeChanges(graph, id, before, node, placedHere)
    for (const [layerId, change] of changes) {
      const bound = Object.keys(updates.get(layerId) ?? {}) as (keyof SceneNode)[]
      graph.updateNode(layerId, omit(change, bound))
    }
  }
}

function resizedByBindings(
  graph: SceneGraph,
  updates: ReadonlyMap<string, Partial<SceneNode>>,
  sizesBefore: ReadonlyMap<string, Size>
): Map<string, Size> {
  const resized = new Map<string, Size>()
  for (const id of updates.keys()) {
    const node = graph.getNode(id)
    const before = sizesBefore.get(id)
    const hasArea = before !== undefined && before.width > 0 && before.height > 0
    if (node && hasArea && (node.width !== before.width || node.height !== before.height)) {
      resized.set(id, before)
    }
  }
  return resized
}

function nearestResizedAbove(
  graph: SceneGraph,
  id: string,
  resized: ReadonlyMap<string, Size>
): string | null {
  let parentId = graph.getNode(id)?.parentId ?? null
  while (parentId && !resized.has(parentId)) {
    parentId = graph.getNode(parentId)?.parentId ?? null
  }
  return parentId
}

function resizeAutoResizingText(
  graph: SceneGraph,
  updates: ReadonlyMap<string, Partial<SceneNode>>
): void {
  for (const [id, changes] of updates) {
    const resized = textAutoResizeChanges(graph, graph.getNode(id), changes)
    if (Object.keys(resized).length > 0) {
      graph.updateNode(id, resized)
    }
  }
}

function layOutChangedLayers(graph: SceneGraph, changed: ReadonlySet<string>): void {
  const containing = containingLayers(graph, changed)
  const isInsideChanged = insideAnyOf(graph, changed)
  const relaidInstances = new Set([...changed, ...containing])
  for (const id of changed) {
    if (!isInsideChanged(id)) {
      computeSubtreeLayouts(graph, id, relaidInstances)
    }
  }
  const depth = depthOf(graph)
  const surrounding = [...containing]
    .filter((id) => !changed.has(id) && !isInsideChanged(id))
    .sort((a, b) => depth(b) - depth(a))
  for (const id of surrounding) {
    computeLayout(graph, id)
  }
}

function containingLayers(graph: SceneGraph, ids: Iterable<string>): Set<string> {
  const containing = new Set<string>()
  for (const id of ids) {
    let parentId = graph.getNode(id)?.parentId
    while (parentId && !containing.has(parentId)) {
      containing.add(parentId)
      parentId = graph.getNode(parentId)?.parentId
    }
  }
  return containing
}

function insideAnyOf(graph: SceneGraph, ids: ReadonlySet<string>): (id: string) => boolean {
  const known = new Map<string, boolean>()
  function isInside(id: string): boolean {
    const parentId = graph.getNode(id)?.parentId
    if (!parentId) {
      return false
    }
    const cached = known.get(parentId)
    if (cached !== undefined) {
      return cached
    }
    const inside = ids.has(parentId) || isInside(parentId)
    known.set(parentId, inside)
    return inside
  }
  return isInside
}

function depthOf(graph: SceneGraph): (id: string) => number {
  const known = new Map<string, number>()
  function depth(id: string): number {
    const cached = known.get(id)
    if (cached !== undefined) {
      return cached
    }
    const parentId = graph.getNode(id)?.parentId
    const result = parentId ? depth(parentId) + 1 : 0
    known.set(id, result)
    return result
  }
  return depth
}
