import { isEqual, uniq } from 'es-toolkit'

import { getAxisAlignedBoundsInParent, getNodeLocalMatrix } from './coordinate'
import { copyGeometryPaths } from './copy'
import {
  computeBounds,
  strokeOverflow,
  transformedRectBounds,
  visualBoundsToRect
} from './geometry'
import type { SceneGraph } from './graph'
import { isEmptyBoolean } from './layout/flow'
import { layoutSizing } from './layout/sizing'
import { isVisibleMask, maskRuns } from './masks'
import Matrix, { type Mat3 } from './matrix'
import { FITTED_CONTAINER_TYPES } from './node-defaults'
import type { Rect, Vector } from './primitives'
import type { SceneNode } from './types'

/**
 * What fitting a group reads: its layers and their parents, as the graph has them or as a resize
 * plans them before writing.
 */
export type GroupFitGraph = Pick<SceneGraph, 'getNode' | 'rootId'>

/**
 * Where a layer sits, with a connector's ends, since a free end is in the parent's axes too, and
 * a boolean's saved geometry, which it drops when it loses its last operand.
 */
type Placement = Pick<SceneNode, 'x' | 'y' | 'width' | 'height'> &
  Partial<Pick<SceneNode, 'connectorStart' | 'connectorEnd' | 'fillGeometry' | 'strokeGeometry'>>

/** What `fitEnclosingGroups` changed, so a caller can undo and redo it. */
export interface GroupFit {
  before: Map<string, Placement>
  after: Map<string, Placement>
  /** Emptied groups, outermost last, with their index in their parent. */
  removed: Array<{ node: SceneNode; index: number }>
}

export interface GroupFitOptions {
  /**
   * The box of a boolean operation's result in its parent's space, which Figma sizes a boolean to,
   * or null to fit its operands. Measuring needs path operations, so the renderer supplies it;
   * left out, a fit on a graph measures with the installed `BooleanMeasurer`, if any.
   */
  booleanBounds?: (node: SceneNode) => Rect | null
}

/**
 * Measures a boolean's result in its parent's space, reading its operands from `graph`, or null
 * for an empty result, which keeps the operands' box.
 */
export type BooleanMeasurer = (graph: SceneGraph, node: SceneNode) => Rect | null

const installedBooleanMeasurers: BooleanMeasurer[] = []

/**
 * Makes `measurer` size booleans to their results in every fit on a graph that brings no
 * `booleanBounds` of its own, until the returned function uninstalls it: the instance sync, a
 * document's load, an import, and the editor's own edits alike. Then the most recent measurer
 * still installed takes over, as with the text measurer, so a closed host's renderer is never
 * asked again.
 */
export function installBooleanMeasurer(measurer: BooleanMeasurer): () => void {
  installedBooleanMeasurers.push(measurer)
  return () => {
    const index = installedBooleanMeasurers.lastIndexOf(measurer)
    if (index !== -1) installedBooleanMeasurers.splice(index, 1)
  }
}

/** `options` measuring booleans on `graph` with the installed measurer when they bring none. */
export function graphFitOptions(graph: SceneGraph, options: GroupFitOptions = {}): GroupFitOptions {
  const measure = installedBooleanMeasurers.at(-1)
  if (options.booleanBounds || !measure) return options
  return { ...options, booleanBounds: (node) => measure(graph, node) }
}

function placement(node: SceneNode): Placement {
  const box = { x: node.x, y: node.y, width: node.width, height: node.height }
  if (node.type === 'BOOLEAN_OPERATION') {
    return {
      ...box,
      fillGeometry: copyGeometryPaths(node.fillGeometry),
      strokeGeometry: copyGeometryPaths(node.strokeGeometry)
    }
  }
  if (node.type !== 'CONNECTOR') return box
  return {
    ...box,
    connectorStart: structuredClone(node.connectorStart),
    connectorEnd: structuredClone(node.connectorEnd)
  }
}

/** A connector end moved by `dx`, `dy` when it is free, as its point is in the parent's axes. */
function shiftedEnd(
  end: SceneNode['connectorStart'],
  dx: number,
  dy: number
): SceneNode['connectorStart'] {
  if (end?.nodeId !== null) return end
  return { ...end, position: { x: end.position.x - dx, y: end.position.y - dy } }
}

/**
 * The groups and booleans whose box follows the layers in a parent, innermost first: the parent
 * and the groups and booleans holding it, up to a layer that keeps its own box. Past that, a
 * boolean still follows, since a frame it takes as an operand gives it what its layers draw, and
 * so do the groups and booleans holding that boolean, unless auto layout places them.
 */
function fittedChain(graph: SceneGraph, parentId: string): SceneNode[] {
  const chain: SceneNode[] = []
  let follows = true
  graph.closest(parentId, (node) => {
    if (!FITTED_CONTAINER_TYPES.has(node.type)) follows = false
    else if (!follows && node.type === 'BOOLEAN_OPERATION') {
      follows = !sitsInLayoutFlow(graph, node)
    }
    if (follows) chain.push(node)
    return false
  })
  return chain
}

/** The booleans holding `node`, nearest first, past the frames they take as operands too. */
function booleanAncestorIds(graph: SceneGraph, node: SceneNode): string[] {
  const ids: string[] = []
  if (node.parentId) {
    graph.closest(node.parentId, (holder) => {
      if (holder.type === 'BOOLEAN_OPERATION') ids.push(holder.id)
      return false
    })
  }
  return ids
}

/** Groups and booleans holding the parents, innermost first. */
function fittedAncestors(graph: SceneGraph, parentIds: Iterable<string>): SceneNode[] {
  const found = new Map<string, { node: SceneNode; depth: number }>()
  for (const parentId of parentIds) {
    const chain = fittedChain(graph, parentId)
    for (const [index, node] of chain.entries()) {
      found.set(node.id, {
        node,
        depth: Math.max(found.get(node.id)?.depth ?? 0, chain.length - index)
      })
    }
  }
  return [...found.values()].sort((a, b) => b.depth - a.depth).map(({ node }) => node)
}

/**
 * The layers a group's box covers, bottom to top. Hidden layers do not count, as in Figma, nor do
 * booleans with no operands unless they keep a finite saved fill and a box sized to it, since a
 * group counts a layer by its box. A mask hides the layers above it outside its shape, so they
 * count only through the mask: the box is the layers below it and the masks.
 */
function groupBoundingLayers(children: readonly SceneNode[]): SceneNode[] {
  const shown = children.filter((child) => child.visible)
  const runs = maskRuns(shown, isVisibleMask)
  const covered =
    runs.length === 0
      ? shown
      : [
          ...shown.slice(0, runs[0].start),
          ...runs.flatMap((run) => shown.slice(run.start, run.maskedStart))
        ]
  return covered.filter((layer) => !isEmptyBoolean(layer))
}

/**
 * A group's box in its parent's space: around the layers it shows, or, with every layer hidden,
 * empty at `origin`, where Figma leaves it.
 */
export function groupBounds(
  graph: GroupFitGraph,
  children: readonly SceneNode[],
  parentId: string,
  origin: Vector
): Rect {
  const layers = groupBoundingLayers(children)
  return layers.length > 0
    ? getAxisAlignedBoundsInParent(layers, parentId, graph)
    : { x: origin.x, y: origin.y, width: 0, height: 0 }
}

/** A child moved back by the group's shift, a connector's free ends with it. */
function shiftedBack(child: SceneNode, dx: number, dy: number): Partial<SceneNode> {
  const moved = { x: child.x - dx, y: child.y - dy }
  if (child.type !== 'CONNECTOR') return moved
  return {
    ...moved,
    connectorStart: shiftedEnd(child.connectorStart, dx, dy),
    connectorEnd: shiftedEnd(child.connectorEnd, dx, dy)
  }
}

function isTransformed(node: SceneNode): boolean {
  return node.rotation !== 0 || node.flipX || node.flipY
}

/**
 * The group's new box in its parent's space and how far its children shift in its own frame, so
 * that the group holds its children while they stay put on the canvas. An unrotated group takes
 * their bounds in its parent's space. A rotated or flipped group keeps its angle: it takes their
 * bounds in its own frame, and its position is solved so its frame still maps every child to the
 * same canvas point, as its rotation and flips are unchanged. A rotated or flipped boolean, whose
 * box comes from its result's path, keeps its bounds.
 */
function fittedBox(
  graph: GroupFitGraph,
  group: SceneNode,
  parentId: string,
  children: SceneNode[],
  options: GroupFitOptions
): { box: Rect; shift: Vector } | null {
  if (!isTransformed(group)) {
    const box =
      (group.type === 'BOOLEAN_OPERATION' ? options.booleanBounds?.(group) : null) ??
      groupBounds(graph, children, parentId, group)
    return { box, shift: { x: box.x - group.x, y: box.y - group.y } }
  }
  if (group.type === 'BOOLEAN_OPERATION') return null
  const local = groupBounds(graph, children, group.id, { x: 0, y: 0 })
  const [px, py] = Matrix.mapPoints(getNodeLocalMatrix(group), [local.x, local.y])
  const sized = { ...group, width: local.width, height: local.height }
  const [qx, qy] = Matrix.mapPoints(getNodeLocalMatrix(sized, { x: 0, y: 0 }), [0, 0])
  return {
    box: { x: px - qx, y: py - qy, width: local.width, height: local.height },
    shift: { x: local.x, y: local.y }
  }
}

const FIT_TOLERANCE = 1e-9

function unchanged(value: number, previous: number): boolean {
  return Math.abs(value - previous) <= FIT_TOLERANCE * Math.max(1, Math.abs(previous))
}

/**
 * The changes that fit `group` to `children`: its box in its parent's space, and each child moved
 * back so it stays put on the canvas. Null when the fit changes nothing.
 */
export function groupFitChanges(
  graph: GroupFitGraph,
  group: SceneNode,
  children: SceneNode[],
  options: GroupFitOptions = {}
): Map<string, Partial<SceneNode>> | null {
  if (!group.parentId) return null
  const fitted = fittedBox(graph, group, group.parentId, children, options)
  if (!fitted) return null
  const { box, shift } = fitted
  // A rotated group's frame leaves rounding residue; a fit within it changes nothing.
  if (
    unchanged(shift.x, 0) &&
    unchanged(shift.y, 0) &&
    unchanged(box.width, group.width) &&
    unchanged(box.height, group.height)
  ) {
    return null
  }
  const changes = new Map<string, Partial<SceneNode>>([[group.id, box]])
  for (const child of children) changes.set(child.id, shiftedBack(child, shift.x, shift.y))
  return changes
}

/** Moves the group to its children's bounds, shifting them back so they stay put. */
function fitGroup(
  graph: SceneGraph,
  group: SceneNode,
  children: SceneNode[],
  fit: GroupFit,
  options: GroupFitOptions
) {
  const changes = groupFitChanges(graph, group, children, options)
  if (!changes) return
  for (const node of [group, ...children]) {
    if (!fit.before.has(node.id)) fit.before.set(node.id, placement(node))
  }
  for (const [id, change] of changes) graph.updateNode(id, change)
  for (const node of [group, ...children]) {
    const current = graph.getNode(node.id)
    if (current) fit.after.set(node.id, placement(current))
  }
}

/**
 * A group left without layers goes away. A boolean stays, as in Figma, as a layer of no size at its
 * parent's origin, without the geometry its operands made.
 */
function settleEmptyContainer(graph: SceneGraph, group: SceneNode, fit: GroupFit) {
  if (group.type === 'BOOLEAN_OPERATION') {
    collapseEmptyBoolean(graph, group, fit)
    return
  }
  if (group.type !== 'GROUP' || !group.parentId) return
  const index = graph.getNode(group.parentId)?.childIds.indexOf(group.id) ?? -1
  fit.removed.push({ node: structuredClone(group), index })
  graph.deleteNode(group.id)
}

function collapseEmptyBoolean(graph: SceneGraph, boolean: SceneNode, fit: GroupFit) {
  const before = placement(boolean)
  const collapsed: Placement = {
    x: 0,
    y: 0,
    width: 0,
    height: 0,
    fillGeometry: [],
    strokeGeometry: []
  }
  if (isEqual(before, collapsed)) return
  if (!fit.before.has(boolean.id)) fit.before.set(boolean.id, before)
  graph.updateNode(boolean.id, collapsed)
  fit.after.set(boolean.id, collapsed)
}

/**
 * Refits the groups and booleans around these parents to their children, keeping every child where
 * it is on the canvas, and removes groups left empty, as Figma does after a layer inside one moves,
 * resizes, or leaves. Rotated or flipped groups keep their angle; a rotated or flipped boolean keeps
 * its bounds. Returns null when nothing changed.
 */
export function fitEnclosingGroups(
  graph: SceneGraph,
  parentIds: Iterable<string>,
  options: GroupFitOptions = {}
): GroupFit | null {
  const fit: GroupFit = { before: new Map(), after: new Map(), removed: [] }
  const measured = graphFitOptions(graph, options)
  for (const group of fittedAncestors(graph, parentIds)) {
    const children = graph.getChildren(group.id)
    if (children.length === 0) settleEmptyContainer(graph, group, fit)
    else fitGroup(graph, group, children, fit, measured)
  }
  return fit.before.size === 0 && fit.removed.length === 0 ? null : fit
}

/** Where a boolean's operand was when a resize began, and where the resize puts it. */
export interface OperandPlacement {
  start: SceneNode
  placed: SceneNode
}

function keptShape({ start, placed }: OperandPlacement): boolean {
  return (
    unchanged(placed.width, start.width) &&
    unchanged(placed.height, start.height) &&
    placed.flipX === start.flipX &&
    placed.flipY === start.flipY
  )
}

function keptPlace(placement: OperandPlacement): boolean {
  const { start, placed } = placement
  return unchanged(placed.x, start.x) && unchanged(placed.y, start.y) && keptShape(placement)
}

function layersKeptTheirPlaces(
  holder: SceneNode,
  startOf: LayerReader,
  placedOf: LayerReader
): boolean {
  return holder.childIds.every((id) => {
    const start = startOf(id)
    const placed = placedOf(id)
    if (!start?.visible || !placed) {
      return true
    }
    return keptPlace({ start, placed }) && layersKeptTheirPlaces(start, startOf, placedOf)
  })
}

/** Files save boxes with float rounding, a few thousandths of a pixel off their operands. */
const SAVED_BOX_SLACK = 0.01

export type LayerReader = (id: string) => SceneNode | undefined

function strokeReach(shape: SceneNode): number {
  return strokeOverflow(shape.strokes, shape.strokeCap, shape.vectorNetwork, shape)
}

function widestStrokeReach(layer: SceneNode): number {
  return Math.max(strokeReach(layer), strokeReach({ ...layer, independentStrokeWeights: false }))
}

/**
 * The boxes a layer draws into, in the boolean's space: a layer holding others draws them, wherever
 * they reach, and a leaf its box grown by its stroke before it turns with the layer.
 */
function drawnBoxes(layer: SceneNode, toBoolean: Mat3, startOf: LayerReader): Rect[] {
  const matrix = Matrix.multiply(toBoolean, getNodeLocalMatrix(layer))
  const layers = layer.childIds.flatMap((id) => startOf(id) ?? []).filter((child) => child.visible)
  if (layers.length > 0) {
    return layers.flatMap((child) => drawnBoxes(child, matrix, startOf))
  }
  const reach = widestStrokeReach(layer)
  const grown = {
    x: -reach,
    y: -reach,
    width: layer.width + 2 * reach,
    height: layer.height + 2 * reach
  }
  return [visualBoundsToRect(transformedRectBounds(matrix, grown))]
}

/**
 * Whether the boolean's box, in its own space, lies within the boxes its operands draw into, as
 * every result's box does; one that does not was saved for operands placed elsewhere.
 */
function boxFitsOperands(
  boolean: Rect,
  operands: readonly SceneNode[],
  startOf: LayerReader
): boolean {
  const union = computeBounds(
    operands.flatMap((operand) => drawnBoxes(operand, Matrix.identity(), startOf))
  )
  return (
    union.x <= SAVED_BOX_SLACK &&
    union.y <= SAVED_BOX_SLACK &&
    union.x + union.width >= boolean.width - SAVED_BOX_SLACK &&
    union.y + union.height >= boolean.height - SAVED_BOX_SLACK
  )
}

/**
 * A boolean's box moved with its operands when every one it shows moved by the same offset and
 * kept its shape, its layers keeping their places inside it, since its result moved with them;
 * null otherwise, to fit the operands. A box that does not fit its operands at the start is stale,
 * and moving it would keep it so.
 */
export function movedBooleanBox(
  boolean: Rect,
  operands: readonly OperandPlacement[],
  startOf: LayerReader,
  placedOf: LayerReader
): Rect | null {
  const shown = operands.filter(({ start }) => start.visible)
  if (
    !shown.every(keptShape) ||
    !shown.every(({ start }) => layersKeptTheirPlaces(start, startOf, placedOf)) ||
    !boxFitsOperands(
      boolean,
      shown.map(({ start }) => start),
      startOf
    )
  ) {
    return null
  }
  const offsets: Vector[] = shown.map(({ start, placed }) => ({
    x: placed.x - start.x,
    y: placed.y - start.y
  }))
  const first = offsets.at(0)
  if (!first) {
    return null
  }
  const movedTogether = offsets.every(
    (offset) => unchanged(offset.x, first.x) && unchanged(offset.y, first.y)
  )
  if (!movedTogether) {
    return null
  }
  const { x, y, width, height } = boolean
  return { x: x + first.x, y: y + first.y, width, height }
}

const PLACEMENT_FIELDS = ['x', 'y', 'width', 'height'] as const

/** Whether a layer's box differs from the one it started a resize with. */
export function placementChanged(start: Rect, current: Rect): boolean {
  return PLACEMENT_FIELDS.some((key) => start[key] !== current[key])
}

function layersMovedWithHolders(graph: SceneGraph, starts: ReadonlyMap<string, Rect>): string[] {
  return [...starts].flatMap(([id, start]) => {
    const node = graph.getNode(id)
    if (!node || !placementChanged(start, node)) {
      return []
    }
    return [id, ...booleanAncestorIds(graph, node)]
  })
}

function isPlacedByLayout(graph: SceneGraph, node: SceneNode): boolean {
  const parent = node.parentId ? graph.getNode(node.parentId) : undefined
  if (!parent) {
    return false
  }
  return parent.layoutMode !== 'NONE' && node.layoutPositioning !== 'ABSOLUTE'
}

function sitsInLayoutFlow(graph: SceneGraph, node: SceneNode): boolean {
  const placedByLayout = graph.closest(
    node.id,
    (layer) => !FITTED_CONTAINER_TYPES.has(layer.type) || isPlacedByLayout(graph, layer)
  )
  return placedByLayout !== undefined && FITTED_CONTAINER_TYPES.has(placedByLayout.type)
}

function isRefittable(graph: SceneGraph, node: SceneNode | undefined): boolean {
  return (
    node?.type === 'BOOLEAN_OPERATION' && node.childIds.length > 0 && !sitsInLayoutFlow(graph, node)
  )
}

function isSizedByLayout(graph: SceneGraph, node: SceneNode): boolean {
  return (
    layoutSizing(graph, node, 'HORIZONTAL') === 'FILL' ||
    layoutSizing(graph, node, 'VERTICAL') === 'FILL'
  )
}

/**
 * Whether an edit inside a boolean refits it: not when auto layout sizes it, itself or through the
 * groups and booleans holding it. One that layout only places takes its result's box, and the
 * caller lays it out again.
 */
function isRefittableAfterEdit(graph: SceneGraph, node: SceneNode | undefined): boolean {
  if (node?.type !== 'BOOLEAN_OPERATION' || node.childIds.length === 0) return false
  const sized = graph.closest(
    node.id,
    (layer) => !FITTED_CONTAINER_TYPES.has(layer.type) || isSizedByLayout(graph, layer)
  )
  return sized === undefined || !FITTED_CONTAINER_TYPES.has(sized.type)
}

/**
 * Refits the booleans a resize moved or reshaped from `starts`, and the groups around them, to
 * their results, as only a renderer measures what the operands make: with nothing to measure them,
 * they keep the boxes the resize planned. A boolean without operands keeps its saved shape, and one
 * that auto layout places, itself or through the groups and booleans holding it, keeps the box
 * layout gives them.
 */
export function fitPlacedBooleans(
  graph: SceneGraph,
  starts: ReadonlyMap<string, Rect>,
  options: GroupFitOptions = {}
): GroupFit | null {
  const measured = graphFitOptions(graph, options)
  if (!measured.booleanBounds) {
    return null
  }
  const booleans = uniq(layersMovedWithHolders(graph, starts)).filter((id) =>
    isRefittable(graph, graph.getNode(id))
  )
  return booleans.length > 0 ? fitEnclosingGroups(graph, booleans, measured) : null
}

/**
 * Refits the booleans edited layers lie in, and the groups around them, to their results: any
 * change to a layer inside a boolean can change what it makes, as the renderer's caches already
 * treat it (`invalidateBooleanAncestors`), past a frame it takes as an operand too. Only a
 * measurer knows the result, so without one nothing changes; a boolean without operands, or one
 * that auto layout sizes, keeps its box. The caller lays out again what the fit changed.
 */
export function fitBooleansAroundLayers(
  graph: SceneGraph,
  layerIds: Iterable<string>,
  options: GroupFitOptions = {}
): GroupFit | null {
  const measured = graphFitOptions(graph, options)
  if (!measured.booleanBounds) {
    return null
  }
  const layers = [...layerIds].flatMap((id) => graph.getNode(id) ?? [])
  const booleans = uniq(layers.flatMap((layer) => booleanAncestorIds(graph, layer))).filter((id) =>
    isRefittableAfterEdit(graph, graph.getNode(id))
  )
  return booleans.length > 0 ? fitEnclosingGroups(graph, booleans, measured) : null
}

/** Reapplies a fit after `undoGroupFit`. */
export function redoGroupFit(graph: SceneGraph, fit: GroupFit): void {
  for (const [id, value] of fit.after) graph.updateNode(id, value)
  for (const { node } of fit.removed) graph.deleteNode(node.id)
}

/** Brings back the groups a fit removed and their earlier bounds. */
export function undoGroupFit(graph: SceneGraph, fit: GroupFit): void {
  // Outer groups were removed after inner ones, so they come back first.
  for (const { node, index } of fit.removed.toReversed()) {
    const parentId = node.parentId ?? graph.rootId
    graph.createNode(node.type, parentId, { ...structuredClone(node), childIds: [] })
    if (index >= 0) graph.insertChildAt(node.id, parentId, index)
  }
  for (const [id, value] of fit.before) graph.updateNode(id, value)
}
