import { compact, isEmptyObject, omit, omitBy } from 'es-toolkit'

import type { SceneGraph, SceneNode } from '@open-pencil/scene-graph'
import { CONSTRAINT_PARENT_TYPES } from '@open-pencil/scene-graph/constraints'
import { fitEnclosingGroups, fitPlacedBooleans } from '@open-pencil/scene-graph/group-bounds'
import {
  enforcedAspectRatio,
  inLayoutFlow,
  layoutSizingInParent,
  relativeChildRect,
  relativeSizeOf,
  isViewport,
  viewportOf
} from '@open-pencil/scene-graph/layout'
import { FITTED_CONTAINER_TYPES } from '@open-pencil/scene-graph/node-defaults'
import type { Size, Vector } from '@open-pencil/scene-graph/primitives'
import {
  collectResizeDescendants,
  computeConstrainedResizeChanges,
  constrainedChildRect,
  flipChanges,
  resizedGeometryChanges,
  type ResizeSnapshot,
  sharedResizeSnapshot
} from '@open-pencil/scene-graph/resize'
import type { Box, LayoutNode } from '@open-pencil/taffy'

import { ownAxisSizingField } from './axis-sizing'
import { keepsSavedLayout, usesDetachedDerivedLayout } from './derived'
import { flowOriginOf, laidOutFlowBox } from './flow-edges'
import { forgetGroupPlacement, type GeometryWriter, groupPlacementStart } from './group-start'
import { layoutPadding, obliqueSizeOf, ratioRoomShift, sharesInPixels } from './node'
import { asTurnedInCell, placedInTurnedBox } from './turn/child'
import { isTurned, keepsOwnAxes, ownAxisAlong } from './turn/kind'

export type ComputeLayoutFn = (graph: SceneGraph, frameId: string) => void

function preservesImportedHugCrossSize(
  graph: SceneGraph,
  frame: SceneNode,
  axis: 'width' | 'height'
): boolean {
  if (frame.source.format !== 'fig' || frame.counterAxisSizing !== 'HUG') return false
  const expectedMode = axis === 'width' ? 'VERTICAL' : 'HORIZONTAL'
  if (frame.layoutMode !== expectedMode) return false
  return graph
    .getChildren(frame.id)
    .some(
      (child) => child.layoutAlignSelf === 'STRETCH' && child.derivedLayout?.[axis] !== undefined
    )
}

/**
 * The smallest move or resize layout writes. Layout computes in 32-bit floats, as Figma stores
 * geometry, and the last bit can differ from the value a file saved; such a difference is no
 * change, and writing it would make a saved layer differ from Figma's.
 */
const LAYOUT_PRECISION = 1e-3

const LAYOUT_GEOMETRY_KEYS = ['x', 'y', 'width', 'height', 'flipX', 'flipY'] as const

type LayoutGeometry = Partial<Pick<SceneNode, (typeof LAYOUT_GEOMETRY_KEYS)[number]>>

/**
 * The geometry changes to write back: only the values that differ, and none that layout could not
 * use. A stored non-finite size can reach layout's arithmetic and overflow it, so the layer keeps
 * the geometry it has rather than a value the document could not hold.
 */
export function layoutGeometryChanges(node: SceneNode, geometry: LayoutGeometry): LayoutGeometry {
  const changes: LayoutGeometry = {}
  for (const key of ['x', 'y', 'width', 'height'] as const) {
    const value = geometry[key]
    if (value === undefined || !Number.isFinite(value)) continue
    if (Math.abs(value - node[key]) >= LAYOUT_PRECISION) changes[key] = value
  }
  for (const key of ['flipX', 'flipY'] as const) {
    const value = geometry[key]
    if (value !== undefined && value !== node[key]) changes[key] = value
  }
  return changes
}

/**
 * Writes only the geometry layout changed. Laying out a large page leaves most layers where they
 * were, and each write would notify every graph listener for nothing. A layer it resizes scales
 * its paths and outlines with its box, as a resize does. A frame it resizes from `before`, by
 * default the size it has, places the layers its constraints govern; `writer` says who resized
 * it: a write those constraints made places its own children in turn.
 */
function writeLayoutGeometry(
  graph: SceneGraph,
  id: string,
  geometry: LayoutGeometry,
  computeLayout: ComputeLayoutFn,
  writer: GeometryWriter = 'parent',
  before?: { width: number; height: number }
): void {
  const node = graph.getNode(id)
  if (!node) return
  const from = before ?? { width: node.width, height: node.height }
  const size = { width: node.width, height: node.height }
  const changes = layoutGeometryChanges(node, geometry)
  if (Object.keys(changes).length > 0) graph.updateNode(id, changes)
  // Laying out what a file holds, as a page opens or its fonts arrive, resizes a layer only where
  // our layout differs from the one the file saved; it keeps the outlines the file saved, and a
  // frame's children keep the places it saved.
  const constrained = writer === 'constraints'
  if (graph.isApplyingDerivedLayout && !constrained) return
  // Text in a flow lays out its own lines for the width layout gives it.
  if (constrained || node.type !== 'TEXT') scaleGeometry(graph, node, size)
  if (!CONSTRAINT_PARENT_TYPES.has(node.type)) return
  if (from.width !== node.width || from.height !== node.height) {
    constrainChildren(graph, node, from, computeLayout, writer)
    rememberPlacedSize(node)
    if (isTopLevel(graph, node)) followViewport(graph, node, node, computeLayout)
  }
}

function isTopLevel(graph: SceneGraph, node: SceneNode): boolean {
  return graph.getNode(node.parentId ?? '')?.type === 'CANVAS'
}

/** The size `vw` and `vh` measure inside `frame`: its own when it is a top-level frame. */
function viewportSize(graph: SceneGraph, frame: SceneNode) {
  if (!isTopLevel(graph, frame)) return viewportOf(graph, frame) ?? null
  return isViewport(frame) ? frame : null
}

/**
 * Gives the layers deeper in a top-level frame that resized their share of it, where no resize
 * of their own parent placed them: a layer inside a frame that kept its size, which layout does
 * not lay out again. A frame in auto layout lays its share-sized children out again; a layer
 * a frame places keeps the edge or centre its constraints pin.
 */
function followViewport(
  graph: SceneGraph,
  viewport: SceneNode,
  parent: SceneNode,
  computeLayout: ComputeLayoutFn
): void {
  let relayout = false
  for (const child of graph.getChildren(parent.id)) {
    const shares = (['HORIZONTAL', 'VERTICAL'] as const).some(
      (axis) => relativeSizeOf(child, axis)?.basis === 'VIEWPORT'
    )
    const inFlow = parent.layoutMode !== 'NONE' && child.layoutPositioning !== 'ABSOLUTE'
    if (shares && inFlow) relayout = true
    // The viewport's own children were placed as it resized.
    else if (shares && parent !== viewport && !FITTED_CONTAINER_TYPES.has(parent.type)) {
      const size = { width: child.width, height: child.height }
      // The parent kept its size, so a share of it resolves to the size it has.
      const { x, y, width, height } = relativeChildRect(child, child, parent, viewport)
      writeLayoutGeometry(graph, child.id, { x, y, width, height }, computeLayout, 'constraints')
      const resized = child.width !== size.width || child.height !== size.height
      if (resized && child.layoutMode !== 'NONE') computeLayout(graph, child.id)
    }
    followViewport(graph, viewport, child, computeLayout)
  }
  if (relayout && parent !== viewport) computeLayout(graph, parent.id)
}

/**
 * Scales a layer's paths and outlines from `size` to the size layout gave it. A saved stroke
 * outline goes where the stroke can be drawn again: an inside stroke clips that outline to the
 * live shape, so the old border would otherwise stay inside the new box.
 */
function scaleGeometry(
  graph: SceneGraph,
  node: SceneNode,
  size: { width: number; height: number }
): void {
  if (node.width === size.width && node.height === size.height) return
  const geometry = resizedGeometryChanges(node, size, node.width, node.height)
  if (!isEmptyObject(geometry)) graph.updateNode(node.id, geometry)
}

/**
 * The size each Hug frame's constrained children were last placed for by layout. Keyed by the
 * node, so a deleted frame's entry goes with it and a restored one starts afresh.
 */
const huggedSizes = new WeakMap<SceneNode, { width: number; height: number }>()

/**
 * Records that a Hug frame's constrained children are placed for the size it has now. Undo and
 * redo put back a frame's hugged size together with the places layout gave its children, so the
 * next layout must move them from that size, not from the one it hugged to before.
 */
export function restoredHuggedSize(frame: SceneNode): void {
  forgetGroupPlacement(frame)
  if (huggedSizes.has(frame)) huggedSizes.set(frame, { width: frame.width, height: frame.height })
}

function rememberPlacedSize(frame: SceneNode): void {
  const placed = huggedSizes.get(frame)
  if (!placed) {
    return
  }
  placed.width = frame.width
  placed.height = frame.height
}

/**
 * Places the children of a frame layout resized by their constraints: every child of a frame
 * without auto layout, and those that ignore an auto layout, as Figma keeps a badge pinned to the
 * right of a Hug button while its label grows. A child it resizes places its own children and
 * lays out again when it has auto layout.
 */
function constrainChildren(
  graph: SceneGraph,
  frame: SceneNode,
  before: { width: number; height: number },
  computeLayout: ComputeLayoutFn,
  writer: GeometryWriter
): void {
  const groupStart = groupPlacementStart(graph, frame, before, writer)
  const groups: SceneNode[] = []
  for (const child of graph.getChildren(frame.id)) {
    if (frame.layoutMode !== 'NONE' && child.layoutPositioning !== 'ABSOLUTE') continue
    if (FITTED_CONTAINER_TYPES.has(child.type)) {
      groups.push(child)
      continue
    }
    const size = { width: child.width, height: child.height }
    const { flipsX, flipsY, ...box } = relativeChildRect(
      child,
      constrainedChildRect(
        child,
        before,
        frame,
        child.horizontalConstraint,
        child.verticalConstraint,
        enforcedAspectRatio(child)
      ),
      frame,
      viewportSize(graph, frame)
    )
    writeLayoutGeometry(
      graph,
      child.id,
      { ...box, ...flipChanges(child, child, flipsX, flipsY) },
      computeLayout,
      'constraints'
    )
    const resized = child.width !== size.width || child.height !== size.height
    if (resized && child.layoutMode !== 'NONE') computeLayout(graph, child.id)
  }
  placeLayersInGroups(graph, frame, groups, groupStart, computeLayout)
}

function placeLayersInGroups(
  graph: SceneGraph,
  frame: SceneNode,
  groups: readonly SceneNode[],
  before: Size,
  computeLayout: ComputeLayoutFn
): void {
  const resized = before.width !== frame.width || before.height !== frame.height
  if (!resized || groups.length === 0) {
    return
  }
  const originals = new Map<string, ResizeSnapshot>()
  for (const group of groups) {
    const descendants = collectResizeDescendants(graph, group.id, sharedResizeSnapshot)
    for (const [id, snapshot] of descendants ?? []) {
      originals.set(id, snapshot)
    }
    originals.set(group.id, sharedResizeSnapshot(group))
  }
  const changes = computeConstrainedResizeChanges(graph, frame.id, before, frame, originals)
  const resizedLayouts = writePlanAndListResizedLayouts(graph, changes)
  const innermostFirst = resizedLayouts.toReversed()
  for (const { node, size } of innermostFirst) {
    constrainChildren(graph, node, size, computeLayout, 'constraints')
    rememberPlacedSize(node)
    computeLayout(graph, node.id)
  }
  fitPlacedBooleans(graph, originals)
  fitEnclosingGroups(
    graph,
    resizedLayouts.flatMap(({ node }) => node.parentId ?? [])
  )
}

function writePlanAndListResizedLayouts(
  graph: SceneGraph,
  changes: ReadonlyMap<string, Partial<SceneNode>>
): { node: SceneNode; size: Size }[] {
  const resizedLayouts: { node: SceneNode; size: Size }[] = []
  for (const [id, change] of changes) {
    const node = graph.getNode(id)
    if (!node) {
      continue
    }
    const geometry = layoutGeometryChanges(node, change)
    if (isEmptyObject(geometry)) {
      continue
    }
    const size = { width: node.width, height: node.height }
    const outlines = omitBy(omit(change, LAYOUT_GEOMETRY_KEYS), (value, key) => node[key] === value)
    graph.updateNode(id, { ...outlines, ...geometry })
    const resized = node.width !== size.width || node.height !== size.height
    if (resized && node.layoutMode !== 'NONE') {
      resizedLayouts.push({ node, size })
    }
  }
  return resizedLayouts
}

/**
 * The size a frame's constrained children move from as it hugs, or null when it hugs no axis.
 * An editor that resizes a Hug frame places its children for the size it sets, which layout then
 * hugs back, as when a parent stretches it; its children move only from the size it last hugged
 * to. An axis it does not hug keeps the size it has.
 */
function hugStart(frame: SceneNode): { width: number; height: number } | null {
  const row = frame.layoutMode === 'HORIZONTAL'
  const hugsWidth = (row ? frame.primaryAxisSizing : frame.counterAxisSizing) === 'HUG'
  const hugsHeight = (row ? frame.counterAxisSizing : frame.primaryAxisSizing) === 'HUG'
  if (!hugsWidth && !hugsHeight) {
    huggedSizes.delete(frame)
    return null
  }
  const hugged = huggedSizes.get(frame)
  return {
    width: hugsWidth && hugged ? hugged.width : frame.width,
    height: hugsHeight && hugged ? hugged.height : frame.height
  }
}

function applyFrameSize(
  graph: SceneGraph,
  frame: SceneNode,
  layoutNode: LayoutNode,
  keepsSaved: boolean,
  computeLayout: ComputeLayoutFn
): void {
  if (frame.layoutMode === 'GRID') {
    if (frame.gridTemplateRows.length === 0) {
      writeLayoutGeometry(
        graph,
        frame.id,
        { height: layoutNode.layout.height },
        computeLayout,
        'own layout'
      )
    }
    return
  }

  const before = hugStart(frame)
  if (!before) return

  const updates: LayoutGeometry = {}
  const derived = keepsSaved ? frame.derivedLayout : null
  const primary = frame.layoutMode === 'HORIZONTAL' ? 'width' : 'height'
  const counter = primary === 'width' ? 'height' : 'width'
  const computed = (axis: 'width' | 'height') =>
    axis === 'width' ? layoutNode.layout.width : layoutNode.layout.height
  if (frame.primaryAxisSizing === 'HUG') updates[primary] = derived?.[primary] ?? computed(primary)
  if (frame.counterAxisSizing === 'HUG') {
    updates[counter] =
      keepsSaved && preservesImportedHugCrossSize(graph, frame, counter)
        ? frame[counter]
        : (derived?.[counter] ?? computed(counter))
  }

  writeLayoutGeometry(graph, frame.id, updates, computeLayout, 'own layout', before)
  huggedSizes.set(frame, { width: frame.width, height: frame.height })
}

function computedChildPosition(
  child: SceneNode,
  placed: Box,
  axis: 'x' | 'y',
  origin: number,
  preservesImportedGeometry: boolean,
  keepsSaved: boolean
): number {
  if (preservesImportedGeometry) return child[axis]
  const computed = origin + (axis === 'x' ? placed.left : placed.top)
  if (child.type === 'INSTANCE' || !keepsSaved || isTurned(child)) {
    return computed
  }
  return child.derivedLayout?.[axis] ?? computed
}

function preservesStaleImportedTextSize(child: SceneNode, axis: 'width' | 'height'): boolean {
  const derivedSize = child.derivedLayout?.[axis]
  return (
    child.type === 'TEXT' &&
    child.source.format === 'fig' &&
    derivedSize !== undefined &&
    Math.abs(child[axis] - derivedSize) > 0.001
  )
}

function computedChildSize(
  child: SceneNode,
  placed: Box,
  axis: 'width' | 'height',
  preservesImportedFrameGeometry: boolean,
  keepsSaved: boolean
): number {
  if (
    preservesImportedFrameGeometry ||
    (keepsSaved && preservesStaleImportedTextSize(child, axis))
  ) {
    return child[axis]
  }
  const computed = placed[axis]
  if (child.type === 'TEXT' && child.source.format === 'fig') {
    return computed > 0 ? computed : child[axis]
  }
  if (!keepsSaved) return computed
  return child.derivedLayout?.[axis] ?? computed
}

function updateChildFromLayout(
  graph: SceneGraph,
  frame: SceneNode,
  child: SceneNode,
  item: LayoutNode,
  origin: Vector,
  keepsSaved: boolean,
  computeLayout: ComputeLayoutFn
): void {
  if (!inLayoutFlow(child)) return

  const savedFig = keepsSaved && child.source.format === 'fig'
  const preservesImportedFrameGeometry =
    savedFig && frame.source.format === 'fig' && (child.type === 'FRAME' || child.type === 'LINE')
  const preservesImportedPosition = preservesImportedFrameGeometry || (savedFig && isTurned(child))
  const placed = placedInTurnedBox(obliqueSizeOf(item, child), item.layout)
  writeLayoutGeometry(
    graph,
    child.id,
    {
      x: computedChildPosition(child, placed, 'x', origin.x, preservesImportedPosition, keepsSaved),
      y: computedChildPosition(child, placed, 'y', origin.y, preservesImportedPosition, keepsSaved),
      width: computedChildSize(child, placed, 'width', preservesImportedFrameGeometry, keepsSaved),
      height: computedChildSize(child, placed, 'height', preservesImportedFrameGeometry, keepsSaved)
    },
    computeLayout
  )
}

export function laysOutOwnChildrenAlone(child: SceneNode): boolean {
  return (
    child.visible &&
    child.layoutPositioning !== 'ABSOLUTE' &&
    child.layoutMode !== 'NONE' &&
    !preservesImportedInstanceInternals(child) &&
    !keepsOwnAxes(child)
  )
}

export function resizedSince(
  graph: SceneGraph,
  id: string,
  before: { width: number; height: number }
): boolean {
  const node = graph.getNode(id)
  return node !== undefined && (node.width !== before.width || node.height !== before.height)
}

function preservesImportedInstanceInternals(child: SceneNode): boolean {
  return child.type === 'INSTANCE' && child.source.format === 'fig'
}

type HugField = 'primaryAxisSizing' | 'counterAxisSizing'

function layOutHoldingHug(
  graph: SceneGraph,
  child: SceneNode,
  fields: HugField[],
  layOut: ComputeLayoutFn
): void {
  const updated = graph.getNode(child.id)
  if (!updated || updated.layoutMode === 'NONE') {
    return
  }
  const held = fields.filter((field) => updated[field] === 'HUG')
  const sizingOfHeld = (sizing: 'FIXED' | 'HUG') =>
    Object.fromEntries(held.map((field) => [field, sizing]))
  if (held.length > 0) {
    graph.updateNode(child.id, sizingOfHeld('FIXED'))
  }
  layOut(graph, child.id)
  if (held.length > 0) {
    graph.updateNode(child.id, sizingOfHeld('HUG'))
  }
}

function recomputeGridChild(
  graph: SceneGraph,
  child: SceneNode,
  computeLayout: ComputeLayoutFn
): void {
  layOutHoldingHug(graph, child, ['primaryAxisSizing', 'counterAxisSizing'], computeLayout)
}

function hugFieldsTheCellFills(grid: SceneNode, child: SceneNode): HugField[] {
  const cell = asTurnedInCell(child)
  const filledAxes = compact([
    layoutSizingInParent(grid, cell, 'HORIZONTAL') === 'FILL' && ownAxisAlong(child, 'width'),
    layoutSizingInParent(grid, cell, 'VERTICAL') === 'FILL' && ownAxisAlong(child, 'height')
  ])
  return filledAxes.map((axis) => ownAxisSizingField(child, axis))
}

function relayOutInCell(
  graph: SceneGraph,
  grid: SceneNode,
  child: SceneNode,
  relayOutSizedAlone: ComputeLayoutFn
): void {
  layOutHoldingHug(graph, child, hugFieldsTheCellFills(grid, child), relayOutSizedAlone)
}

export function applyComputedLayout(
  graph: SceneGraph,
  frame: SceneNode,
  layoutNode: LayoutNode,
  computeLayout: ComputeLayoutFn,
  relayOutSizedAlone: ComputeLayoutFn = computeLayout
): void {
  const keepsSaved = keepsSavedLayout(graph, frame)
  applyFrameSize(graph, frame, layoutNode, keepsSaved, computeLayout)

  const children = graph.getChildren(frame.id)
  const box = laidOutFlowBox(layoutNode)
  const across = frame.layoutMode === 'VERTICAL' ? 'width' : 'height'
  const padding = layoutPadding(frame)
  const inner =
    across === 'width'
      ? layoutNode.layout.width - padding.left - padding.right
      : layoutNode.layout.height - padding.top - padding.bottom
  let index = 0
  for (const child of children) {
    const item = box.node.children.at(index)
    if (!item) continue
    index++

    const shift = ratioRoomShift(item, child, frame, inner)
    const flowOrigin = flowOriginOf(layoutNode, frame, box, child)
    const origin =
      across === 'width'
        ? { x: flowOrigin.x + shift, y: flowOrigin.y }
        : { x: flowOrigin.x, y: flowOrigin.y + shift }
    const sizedAlone = { width: child.width, height: child.height }
    updateChildFromLayout(graph, frame, child, item, origin, keepsSaved, computeLayout)

    if (!child.visible) continue
    if (preservesImportedInstanceInternals(child)) continue

    if (usesDetachedDerivedLayout(graph, child)) {
      computeLayout(graph, child.id)
      continue
    }

    if (laysOutOwnChildrenAlone(child)) {
      if (!resizedSince(graph, child.id, sizedAlone)) {
        continue
      }
      if (frame.layoutMode === 'GRID') {
        relayOutInCell(graph, frame, child, relayOutSizedAlone)
      } else {
        relayOutSizedAlone(graph, child.id)
      }
      continue
    }

    if (child.layoutMode !== 'NONE') {
      if (child.layoutMode === 'GRID' && child.layoutPositioning !== 'ABSOLUTE') {
        computeLayout(graph, child.id)
      } else if (frame.layoutMode === 'GRID' && child.layoutPositioning !== 'ABSOLUTE') {
        recomputeGridChild(graph, child, computeLayout)
      } else if (
        resizedSince(graph, child.id, sizedAlone) &&
        graph.getChildren(child.id).some(sharesInPixels)
      ) {
        // A turned layer took its shares in pixels of the size this frame had before layout
        // resized it.
        computeLayout(graph, child.id)
      } else {
        applyComputedLayout(graph, child, item, computeLayout, relayOutSizedAlone)
      }
    }
  }
}
