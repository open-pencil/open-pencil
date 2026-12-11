import { omitBy, pick } from 'es-toolkit'

import type { ConstraintType, SceneGraph, SceneNode } from '@open-pencil/scene-graph'
import { fitEnclosingGroups } from '@open-pencil/scene-graph/group-bounds'
import { layoutSizing, type LayoutSizingAxis } from '@open-pencil/scene-graph/layout'
import { FITTED_CONTAINER_TYPES } from '@open-pencil/scene-graph/node-defaults'
import type { Size } from '@open-pencil/scene-graph/primitives'
import {
  computeConstrainedResizeChanges,
  resizedGeometryChanges,
  sharedResizeSnapshot,
  type ResizeSnapshot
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
 * does, from the outermost down: a layer that placement resizes places its own layers in turn,
 * from the size it had. A size a binding sets stays.
 */
function placeLayersOfResized(
  graph: SceneGraph,
  updates: ReadonlyMap<string, Partial<SceneNode>>,
  sizesBefore: ReadonlyMap<string, Size>
): void {
  const depth = depthOf(graph)
  const levels: Map<string, Size>[] = []
  const placeLater = (id: string, before: Size) => {
    while (levels.length <= depth(id)) {
      levels.push(new Map())
    }
    const level = levels[depth(id)]
    if (!level.has(id)) {
      level.set(id, before)
    }
  }
  for (const id of updates.keys()) {
    const node = graph.getNode(id)
    const before = sizesBefore.get(id)
    if (!node || !before) {
      continue
    }
    const placedFrom = sizeBeforeOnOwnAxes(graph, node, before)
    if (resizedWithArea(placedFrom, node)) {
      placeLater(id, placedFrom)
    }
  }
  for (const level of levels) {
    for (const [id, before] of level) {
      placeOwnLayers(graph, id, before, placeLater)
    }
  }
}

/**
 * The size a layer's layers were placed for, on the axes it sizes itself. On an axis that layout
 * sizes, Hug or Fill, layout sets the size again whatever a binding writes, and places the layers
 * itself.
 */
function sizeBeforeOnOwnAxes(graph: SceneGraph, node: SceneNode, before: Size): Size {
  const setByLayout = (axis: LayoutSizingAxis) => layoutSizing(graph, node, axis) !== 'FIXED'
  return {
    width: setByLayout('HORIZONTAL') ? node.width : before.width,
    height: setByLayout('VERTICAL') ? node.height : before.height
  }
}

function placeOwnLayers(
  graph: SceneGraph,
  id: string,
  before: Size,
  placeLater: (id: string, before: Size) => void
): void {
  const node = graph.getNode(id)
  if (!node || node.childIds.length === 0) {
    return
  }
  const placed = childrenThroughGroups(graph, node)
  const plan = computeConstrainedResizeChanges(boundSidesPinned(graph), id, before, node, placed)
  const groupsAroundKeptSizes = new Set<string>()
  for (const [layerId, change] of plan) {
    const layer = graph.getNode(layerId)
    if (!layer) {
      continue
    }
    const size = { width: layer.width, height: layer.height }
    const written = writeChanged(graph, layer, keepingBoundSize(layer, change))
    remeasureWrappedText(graph, layer, written)
    if (keepsBoundSize(layer) && layer.parentId) {
      groupsAroundKeptSizes.add(layer.parentId)
    }
    if (placesOwnLayers(layer) && resizedWithArea(size, layer)) {
      placeLater(layerId, size)
    }
  }
  fitEnclosingGroups(graph, groupsAroundKeptSizes)
}

/**
 * The graph as placement sees it: a side a binding sizes does not stretch, so a layer stretched
 * on it keeps its place as Figma keeps it, and never turns over. A locked ratio would size that
 * side too, and the binding writes it back, so the layer's place would drift on every switch.
 */
function boundSidesPinned(graph: SceneGraph) {
  return {
    rootId: graph.rootId,
    getNode: (id: string) => {
      const node = graph.getNode(id)
      if (!node || !keepsBoundSize(node)) {
        return node
      }
      const pinned = (axis: 'width' | 'height', constraint: ConstraintType) =>
        axis in node.boundVariables && constraint === 'STRETCH' ? 'MIN' : constraint
      return {
        ...node,
        horizontalConstraint: pinned('width', node.horizontalConstraint),
        verticalConstraint: pinned('height', node.verticalConstraint),
        targetAspectRatio: null
      }
    }
  }
}

function keepsBoundSize(layer: SceneNode): boolean {
  return 'width' in layer.boundVariables || 'height' in layer.boundVariables
}

/** A text that grows in height wraps its lines again at the width placement gave it, as in Figma. */
function remeasureWrappedText(
  graph: SceneGraph,
  layer: SceneNode,
  written: Partial<SceneNode>
): void {
  if (layer.textAutoResize !== 'HEIGHT' || written.width === undefined) {
    return
  }
  writeChanged(graph, layer, textAutoResizeChanges(graph, layer, written))
}

function childrenThroughGroups(graph: SceneGraph, parent: SceneNode): Map<string, ResizeSnapshot> {
  const placed = new Map<string, ResizeSnapshot>()
  const collect = (container: SceneNode) => {
    for (const childId of container.childIds) {
      const child = graph.getNode(childId)
      if (!child) {
        continue
      }
      placed.set(childId, sharedResizeSnapshot(child))
      if (FITTED_CONTAINER_TYPES.has(child.type)) {
        collect(child)
      }
    }
  }
  collect(parent)
  return placed
}

function placesOwnLayers(layer: SceneNode): boolean {
  return layer.childIds.length > 0 && !FITTED_CONTAINER_TYPES.has(layer.type)
}

const SIDES = ['width', 'height'] as const
const FLIP_OF_SIDE = { width: 'flipX', height: 'flipY' } as const

function keepingBoundSize(layer: SceneNode, change: Partial<SceneNode>): Partial<SceneNode> {
  const isBound = (axis: 'width' | 'height') => axis in layer.boundVariables
  if (!keepsBoundSize(layer)) {
    return change
  }
  const width = isBound('width') ? layer.width : (change.width ?? layer.width)
  const height = isBound('height') ? layer.height : (change.height ?? layer.height)
  const freeFlips = SIDES.filter((side) => !isBound(side)).map((side) => FLIP_OF_SIDE[side])
  return {
    ...pick(change, ['x', 'y', ...freeFlips]),
    width,
    height,
    ...resizedGeometryChanges(layer, layer, width, height)
  }
}

function writeChanged(
  graph: SceneGraph,
  layer: SceneNode,
  change: Partial<SceneNode>
): Partial<SceneNode> {
  const changed = omitBy(change, (value, key) => Object.is(layer[key], value))
  if (Object.keys(changed).length > 0) {
    graph.updateNode(layer.id, changed)
  }
  return changed
}

function resizedWithArea(before: Size, after: Size): boolean {
  const hasArea = (size: Size) => size.width > 0 && size.height > 0
  const resized = before.width !== after.width || before.height !== after.height
  return resized && hasArea(before) && hasArea(after)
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
