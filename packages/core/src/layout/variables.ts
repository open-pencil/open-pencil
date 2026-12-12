import { pick } from 'es-toolkit'

import type { ConstraintType, SceneGraph, SceneNode } from '@open-pencil/scene-graph'
import { SIZE_FIELDS } from '@open-pencil/scene-graph/fields'
import { fitEnclosingGroups } from '@open-pencil/scene-graph/group-bounds'
import { hasInstanceOverride, writeChanged } from '@open-pencil/scene-graph/instances'
import {
  enforcedAspectRatio,
  layoutSizing,
  type LayoutSizingAxis
} from '@open-pencil/scene-graph/layout'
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
    placeLayersOfResized(graph, { updates, sizesBefore })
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

interface BindingPass {
  updates: ReadonlyMap<string, Partial<SceneNode>>
  sizesBefore: ReadonlyMap<string, Size>
}

function placeLayersOfResized(graph: SceneGraph, pass: BindingPass): void {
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
  const placeFrom = (node: SceneNode, before: Size) => placeLater(node.id, before)
  for (const id of pass.updates.keys()) {
    const node = graph.getNode(id)
    const before = pass.sizesBefore.get(id)
    if (node && before) {
      placeFrom(node, before)
    }
  }
  for (const level of levels) {
    for (const [id, before] of level) {
      const node = graph.getNode(id)
      if (!node) {
        continue
      }
      const placedFrom = sizeBeforeOnOwnAxes(graph, node, before)
      if (resizedWithArea(placedFrom, node)) {
        placeOwnLayers(graph, pass, id, placedFrom, placeFrom)
      }
    }
  }
}

/**
 * The size a layer's layers were placed for, on the axes it sizes itself. On an axis that layout
 * sizes, Hug or Fill, layout sets the size again whatever a binding or a constraint writes, and
 * places the layers itself.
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
  pass: BindingPass,
  id: string,
  before: Size,
  placeFrom: (node: SceneNode, before: Size) => void
): void {
  const node = graph.getNode(id)
  if (!node || node.childIds.length === 0) {
    return
  }
  const fixedSides = (layer: SceneNode) => sidesBindingsFix(graph, pass, layer)
  const placed = layersAsBeforeBindings(graph, pass, node, fixedSides)
  const plan = computeConstrainedResizeChanges(
    asBindingsFixThem(graph, fixedSides, (layer) =>
      bindingsKeepRatio(layer, fixedSides(layer), pass.sizesBefore.get(layer.id) ?? layer)
    ),
    id,
    before,
    node,
    placed
  )
  const groupsToRefit = new Set<string>()
  for (const [layerId, change] of plan) {
    const layer = graph.getNode(layerId)
    if (!layer) {
      continue
    }
    const size = { width: layer.width, height: layer.height }
    const written = writeChanged(
      graph,
      layerId,
      keepingFixedSides(layer, change, fixedSides(layer))
    )
    const remeasured = remeasureWrappedText(graph, layer, written)
    if ((fixedSides(layer).length > 0 || remeasured) && layer.parentId) {
      groupsToRefit.add(layer.parentId)
    }
    if (placesOwnLayers(layer)) {
      placeFrom(layer, size)
    }
  }
  fitEnclosingGroups(graph, groupsToRefit)
}

type Side = (typeof SIZE_FIELDS)[number]

function sidesBindingsFix(graph: SceneGraph, pass: BindingPass, layer: SceneNode): Side[] {
  const written = pass.updates.get(layer.id) ?? {}
  const bound = (side: Side) =>
    side in layer.boundVariables &&
    !hasInstanceOverride(graph, layer.id, side) &&
    graph.resolveNumberVariableForNode(layer.id, layer.boundVariables[side]) !== undefined
  return SIZE_FIELDS.filter((side) => bound(side) || side in written)
}

/**
 * Figma places a layer by its constraints from the box it had before its bindings resized it, and
 * the bindings then set their sides again; a binding resizes from the top left, so only the size
 * differs from that box.
 */
function layersAsBeforeBindings(
  graph: SceneGraph,
  pass: BindingPass,
  parent: SceneNode,
  fixedSides: (layer: SceneNode) => Side[]
): Map<string, ResizeSnapshot> {
  const placed = new Map<string, ResizeSnapshot>()
  const collect = (container: SceneNode) => {
    for (const childId of container.childIds) {
      const child = graph.getNode(childId)
      if (!child) {
        continue
      }
      const sizeBeforeBindings = fixedSides(child).length > 0 ? pass.sizesBefore.get(childId) : null
      placed.set(childId, { ...sharedResizeSnapshot(child), ...sizeBeforeBindings })
      if (FITTED_CONTAINER_TYPES.has(child.type)) {
        collect(child)
      }
    }
  }
  collect(parent)
  return placed
}

/**
 * The graph as placement sees it: a side a binding sets does not stretch, so a layer stretched on
 * it keeps its place, as Figma keeps it, and never turns over. A locked ratio holds only where the
 * bindings set both sides to it: the bindings size the side they leave from the ratio afterwards,
 * and Figma's sizing of a side that breaks the ratio is not followed, so keeping it would drift.
 */
function asBindingsFixThem(
  graph: SceneGraph,
  fixedSides: (layer: SceneNode) => Side[],
  keepsRatio: (layer: SceneNode) => boolean
) {
  return {
    rootId: graph.rootId,
    getNode: (id: string) => {
      const node = graph.getNode(id)
      const sides = node ? fixedSides(node) : []
      if (!node || sides.length === 0) {
        return node
      }
      const pinned = (side: Side, constraint: ConstraintType) =>
        sides.includes(side) && constraint === 'STRETCH' ? 'MIN' : constraint
      return {
        ...node,
        horizontalConstraint: pinned('width', node.horizontalConstraint),
        verticalConstraint: pinned('height', node.verticalConstraint),
        targetAspectRatio: keepsRatio(node) ? node.targetAspectRatio : null
      }
    }
  }
}

function bindingsKeepRatio(layer: SceneNode, sides: Side[], placedFrom: Size): boolean {
  const ratio = enforcedAspectRatio(layer)
  const holds = (size: Size) =>
    ratio !== null && Math.abs(size.width - size.height * ratio) < RATIO_TOLERANCE
  return sides.length === SIZE_FIELDS.length && holds(layer) && holds(placedFrom)
}

/** Sizes resolved from bindings in 32-bit floats, as Figma stores them, round the ratio slightly. */
const RATIO_TOLERANCE = 1e-3

function remeasureWrappedText(
  graph: SceneGraph,
  layer: SceneNode,
  written: Partial<SceneNode>
): boolean {
  if (layer.textAutoResize !== 'HEIGHT' || written.width === undefined) {
    return false
  }
  const remeasured = writeChanged(graph, layer.id, textAutoResizeChanges(graph, layer, written))
  return Object.keys(remeasured).length > 0
}

function placesOwnLayers(layer: SceneNode): boolean {
  return layer.childIds.length > 0 && !FITTED_CONTAINER_TYPES.has(layer.type)
}

const FLIP_OF_SIDE = { width: 'flipX', height: 'flipY' } as const

function keepingFixedSides(
  layer: SceneNode,
  change: Partial<SceneNode>,
  fixedSides: Side[]
): Partial<SceneNode> {
  if (fixedSides.length === 0) {
    return change
  }
  const sizeOf = (side: Side) =>
    fixedSides.includes(side) ? layer[side] : (change[side] ?? layer[side])
  const width = sizeOf('width')
  const height = sizeOf('height')
  const freeFlips = SIZE_FIELDS.filter((side) => !fixedSides.includes(side)).map(
    (side) => FLIP_OF_SIDE[side]
  )
  return {
    ...pick(change, ['x', 'y', ...freeFlips]),
    width,
    height,
    ...resizedGeometryChanges(layer, layer, width, height)
  }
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
