import { hitsConnectorLine } from './connectors/hit'
import { getWorldMatrix, isTransformed } from './coordinate'
import { showsDrawnLayers } from './generated'
import type { SceneGraph } from './graph'
import { paintOrder } from './layout/stacking'
import { asMaskShape, isVisibleMask, maskRuns, type MaskRun } from './masks'
import Matrix, { type Mat3 } from './matrix'
import { clipsChildren } from './node-defaults'
import { hitsShape, strokeReach } from './outline/hit'
import { paintShows } from './paints/shows'
import type { Vector } from './primitives'
import { drawnPlace, isDrawnTilted, pointOnDrawnLayer, type DrawnPlace } from './transform3d/drawn'
import type { SceneNode, NodeType } from './types'

const CONTAINER_TYPES = new Set<NodeType>([
  'CANVAS',
  'FRAME',
  'GROUP',
  'SECTION',
  'COMPONENT',
  'COMPONENT_SET',
  'INSTANCE',
  'SLIDE',
  'SLIDE_ROW',
  'SLIDE_GRID',
  // A spec's blocks are hit through it, so a double-click reaches the block it lands on.
  'SPEC'
])
/** What holds a deck's slides: never selected from the canvas, and no target of a drop. */
const SLIDE_HOLDER_TYPES = new Set<NodeType>(['SLIDE_ROW', 'SLIDE_GRID'])
const OPAQUE_CONTAINER_TYPES = new Set<NodeType>(['COMPONENT', 'INSTANCE'])

/** Whether a container's own paints show, so its empty area is drawn (`paintShows`). */
function showsPaint(node: SceneNode): boolean {
  return node.fills.some(paintShows) || node.strokes.some(paintShows)
}

function isTopLevel(graph: SceneGraph, node: SceneNode): boolean {
  const parent = node.parentId ? graph.nodes.get(node.parentId) : undefined
  return parent?.type === 'CANVAS' || parent?.type === 'SECTION'
}

/**
 * An open container whose empty area still belongs to it, as in Figma: a top-level frame with auto
 * layout is selected, hovered, and dragged by its gaps and padding, while its children stay one
 * click away, with or without a fill. A plain top-level frame's empty area is background, and a
 * nested frame's empty area belongs to it only as a click target (see `frameChildAt`).
 */
function ownsItsEmptyArea(graph: SceneGraph, node: SceneNode): boolean {
  return node.type === 'FRAME' && node.layoutMode !== 'NONE' && isTopLevel(graph, node)
}

function hasTransformedAncestor(
  node: SceneNode,
  graph: SceneGraph,
  cache: Map<string, boolean>
): boolean {
  const cached = cache.get(node.id)
  if (cached !== undefined) return cached
  const parent = node.parentId ? graph.getNode(node.parentId) : undefined
  const transformed =
    isTransformed(node) || (parent ? hasTransformedAncestor(parent, graph, cache) : false)
  cache.set(node.id, transformed)
  return transformed
}

/** Whether the point lies in the node's box, grown by `pad` canvas units on every side. */
function containsPoint(
  px: number,
  py: number,
  node: SceneNode,
  graph: SceneGraph,
  transformCache: Map<string, boolean>,
  pad = 0
): boolean {
  if (!hasTransformedAncestor(node, graph, transformCache)) {
    const absolute = graph.getAbsolutePosition(node.id)
    return (
      px >= absolute.x - pad &&
      px <= absolute.x + node.width + pad &&
      py >= absolute.y - pad &&
      py <= absolute.y + node.height + pad
    )
  }

  const m = getWorldMatrix(node, graph)

  const inv = Matrix.invert(m)
  if (!inv) return false

  const [localX, localY] = Matrix.mapPoints(inv, [px, py])
  return (
    localX >= -pad && localX <= node.width + pad && localY >= -pad && localY <= node.height + pad
  )
}

/**
 * How a walk down the layers takes a click. `deep` reaches past containers to the deepest layer;
 * `pad`, in canvas units, grows each leaf layer's box, as Figma takes a click a few screen pixels
 * outside a shape; `instanceBodies` lets a deep walk take an instance's empty area whatever its
 * fill, as a plain click does, where a ⌘-click counts only a fill that shows.
 */
interface HitWalk {
  deep: boolean
  pad: number
  instanceBodies: boolean
  /** Whether locked layers are hit, as by a right-click; see `SelectableHitOptions.locked`. */
  locked: boolean
  transformCache: Map<string, boolean>
  /** Where layers are drawn away from where they rest; see `SelectableHitOptions.drawn`. */
  drawn?: DrawnPoint
}

/**
 * Where a canvas point falls on a layer as it rests, for a point on the layer where it is drawn:
 * the same spot of it, so a layer drawn moved, turned, or resized is hit where it is drawn.
 */
export type DrawnPoint = (node: SceneNode, point: Vector) => Vector

/** Where no layer is: what a point falls on for a layer that does not show. */
const NOWHERE: Vector = { x: Number.NaN, y: Number.NaN }

/** Where layers with 3D transforms are drawn, or nothing when the document has none. */
function tiltedPoints(graph: SceneGraph): DrawnPoint | undefined {
  if (!graph.hasTiltedLayers()) return undefined
  const places = new Map<string, { drawn: DrawnPlace; rest: Mat3 } | null>()
  return (node, point) => {
    let place = places.get(node.id)
    if (place === undefined) {
      place = isDrawnTilted(graph, node)
        ? { drawn: drawnPlace(graph, node), rest: getWorldMatrix(node, graph) }
        : null
      places.set(node.id, place)
    }
    if (!place) return point
    const local = pointOnDrawnLayer(place.drawn, point)
    return local ? Matrix.mapPoint(place.rest, local) : NOWHERE
  }
}

function walkOf(
  graph: SceneGraph,
  deep: boolean,
  pad = 0,
  instanceBodies = false,
  locked = false,
  drawn: DrawnPoint | undefined = tiltedPoints(graph)
): HitWalk {
  return { deep, pad, instanceBodies, locked, transformCache: new Map(), drawn }
}

/** The point a walk tests `node` at: where the click falls on it as it rests. */
function on(walk: Pick<HitWalk, 'drawn'>, node: SceneNode, px: number, py: number): Vector {
  return walk.drawn ? walk.drawn(node, { x: px, y: py }) : { x: px, y: py }
}

/** Whether a container's empty area under the point takes a click reaching past containers. */
function takesEmptyArea(graph: SceneGraph, node: SceneNode, walk: HitWalk): boolean {
  // Figma counts an empty area only where a paint shows, except a main component's, which always
  // counts, and an instance's when the click is a plain one.
  if (node.type === 'COMPONENT' || showsPaint(node) || ownsItsEmptyArea(graph, node)) return true
  return walk.instanceBodies && node.type === 'INSTANCE'
}

/**
 * What a hit inside a container reports: the container itself when it is locked (a locked layer,
 * where one is hit at all, stands in for everything inside it) or the walk stops at containers.
 */
function standIn(container: SceneNode, hit: SceneNode, deep: boolean): SceneNode {
  return container.locked || !deep ? container : hit
}

function hitTestTransparentContainer(
  graph: SceneGraph,
  px: number,
  py: number,
  child: SceneNode,
  walk: HitWalk
): SceneNode | null {
  if (child.type === 'GROUP') {
    // A group fits its layers, so a padded click on one at its edge falls just outside it. Its
    // resting box says nothing of where a timeline draws its layers, so those are asked each.
    const at = on(walk, child, px, py)
    if (!walk.drawn && !containsPoint(at.x, at.y, child, graph, walk.transformCache, walk.pad))
      return null
    // A group has no area of its own, as in Figma: between its layers the click falls through to
    // whatever lies under the group.
    const childHit = hitTestChildren(graph, px, py, child.id, walk)
    return childHit ? standIn(child, childHit, walk.deep) : null
  }

  const childHit = hitTestChildren(graph, px, py, child.id, walk)
  if (childHit) return standIn(child, childHit, true)

  const at = on(walk, child, px, py)
  if (
    containsPoint(at.x, at.y, child, graph, walk.transformCache) &&
    takesEmptyArea(graph, child, walk)
  )
    return child
  return null
}

/**
 * The mask run holding each child, asked for from the top child down: the walk steps back through
 * the runs once rather than searching them for every child.
 */
function maskRunCursor(
  graph: SceneGraph,
  childIds: readonly string[]
): (index: number) => MaskRun | undefined {
  const runs = maskRuns(childIds, (id) => {
    const child = graph.nodes.get(id)
    return child !== undefined && isVisibleMask(child)
  })
  let runIndex = runs.length - 1
  return (index) => {
    while (runIndex >= 0 && runs[runIndex].start > index) runIndex--
    const run = runs.at(runIndex)
    return run && runIndex >= 0 && index >= run.maskedStart ? run : undefined
  }
}

/**
 * Whether the point lies on what a run's masks draw, or there is no run to hold it to. A container
 * mask draws its own paint and its layers, so a click between its layers is outside it.
 */
function insideMasks(
  graph: SceneGraph,
  px: number,
  py: number,
  childIds: readonly string[],
  run: MaskRun | undefined,
  walk: HitWalk
): boolean {
  if (!run) return true
  return childIds.slice(run.start, run.maskedStart).some((id) => {
    const mask = graph.nodes.get(id)
    if (!mask) return false
    const at = on(walk, mask, px, py)
    if (!CONTAINER_TYPES.has(mask.type)) {
      return hitsLeaf(graph, at.x, at.y, asMaskShape(mask), walk.transformCache, 0)
    }
    if (showsPaint(mask) && containsPoint(at.x, at.y, mask, graph, walk.transformCache)) return true
    const drawn: HitWalk = { ...walk, deep: true, pad: 0, locked: true }
    return hitTestChildren(graph, px, py, mask.id, drawn) !== null
  })
}

/** The topmost layer under the point among a container's children. */
function hitTestChildren(
  graph: SceneGraph,
  px: number,
  py: number,
  parentId: string,
  walk: HitWalk
): SceneNode | null {
  const parent = graph.nodes.get(parentId)
  if (!parent) return null
  const { transformCache, pad } = walk

  if (clipsChildren(parent)) {
    const at = on(walk, parent, px, py)
    if (!containsPoint(at.x, at.y, parent, graph, transformCache)) return null
  }

  const order = paintOrder(parent)
  const runAt = maskRunCursor(graph, order)
  // Each run's masks are tested once per query, however many siblings they mask.
  const covered = new Map<MaskRun, boolean>()
  const inside = (run: MaskRun | undefined) => {
    if (!run) return true
    let hit = covered.get(run)
    if (hit === undefined) {
      hit = insideMasks(graph, px, py, order, run, walk)
      covered.set(run, hit)
    }
    return hit
  }
  for (let i = order.length - 1; i >= 0; i--) {
    const run = runAt(i)
    const child = graph.nodes.get(order[i])
    // A locked layer and everything in it are invisible to a press and to hover, as in Figma: a
    // click falls through to what lies under it, and a drag from it draws a marquee.
    if (!child || child.internalOnly || !child.visible || (child.locked && !walk.locked)) continue
    // Where its masks cut a layer away, a click falls through to what lies under it (Figma, live).
    if (!inside(run)) continue
    const at = on(walk, child, px, py)
    if (CONTAINER_TYPES.has(child.type)) {
      if (OPAQUE_CONTAINER_TYPES.has(child.type) && !walk.deep) {
        // A plain click takes an instance or component anywhere in its box, with a fill or
        // without, as in Figma.
        if (containsPoint(at.x, at.y, child, graph, transformCache)) return child
        continue
      }
      const hit = hitTestTransparentContainer(graph, px, py, child, walk)
      if (hit) return hit
      continue
    }

    if (child.type === 'CONNECTOR') {
      if (hitsConnectorLine(graph, child, at.x, at.y, pad)) return child
      continue
    }
    if (hitsLeaf(graph, at.x, at.y, child, transformCache, pad)) return child
    if (hitsRender(graph, px, py, child, walk)) return child
  }

  return null
}

/**
 * Whether a click lands on what a generated frame that lets its sublayers be read drew, as a code
 * component's menu that opens past its box: it is hit as the frame, wherever it is drawn.
 */
function hitsRender(
  graph: SceneGraph,
  px: number,
  py: number,
  node: SceneNode,
  walk: HitWalk
): boolean {
  if (!showsDrawnLayers(node)) return false
  return hitTestChildren(graph, px, py, node.id, { ...walk, deep: true, locked: true }) !== null
}

/**
 * Whether a click lands on a leaf layer: on what its paints draw, as Figma tests shapes (see
 * `hitsShape`), or on its box for layers without an outline to test, such as text.
 */
function hitsLeaf(
  graph: SceneGraph,
  px: number,
  py: number,
  node: SceneNode,
  transformCache: Map<string, boolean>,
  pad: number
): boolean {
  if (!containsPoint(px, py, node, graph, transformCache, pad + strokeReach(node))) return false
  return (
    hitsShape(graph, node, px, py, pad) ?? containsPoint(px, py, node, graph, transformCache, pad)
  )
}

export function hitTest(
  graph: SceneGraph,
  px: number,
  py: number,
  scopeId?: string
): SceneNode | null {
  const scope = scopeId ?? graph.rootId
  return hitTestChildren(graph, px, py, scope, walkOf(graph, false))
}

export function hitTestDeep(
  graph: SceneGraph,
  px: number,
  py: number,
  scopeId?: string,
  pad = 0,
  drawn?: DrawnPoint
): SceneNode | null {
  const scope = scopeId ?? graph.rootId
  return hitTestChildren(graph, px, py, scope, walkOf(graph, true, pad, false, false, drawn))
}

/**
 * A container a click looks into by itself, as in Figma: a top-level frame (on the page or in a
 * section), section, or slide that holds layers, a component set, and what holds a deck's slides. On a FigJam board frames stay
 * closed (`framesOpen` false): a click inside one selects the frame.
 */
function opensByItself(graph: SceneGraph, node: SceneNode, framesOpen = true): boolean {
  if (node.type === 'COMPONENT_SET' || SLIDE_HOLDER_TYPES.has(node.type)) return true
  if (node.childIds.length === 0) return false
  if (node.type === 'SECTION' || node.type === 'SLIDE') return true
  return framesOpen && node.type === 'FRAME' && isTopLevel(graph, node)
}

/**
 * The topmost frame among a container's children whose bounds hold the point, filled or not: in
 * Figma a click on the empty area of a frame inside an open container, or of an empty frame on the
 * page or in a section, selects that frame, while a deep (⌘) click looks through it.
 */
function frameChildAt(
  graph: SceneGraph,
  container: SceneNode,
  px: number,
  py: number,
  framesOpen = true,
  locked = false,
  drawn?: DrawnPoint
): SceneNode | null {
  const transformCache = new Map<string, boolean>()
  for (let i = container.childIds.length - 1; i >= 0; i--) {
    const child = graph.nodes.get(container.childIds[i])
    if (!child || child.internalOnly || !child.visible || child.type !== 'FRAME') continue
    if (child.locked && !locked) continue
    // A board, such as a top-level frame in a section, keeps its empty area as background.
    if (opensByItself(graph, child, framesOpen) && !ownsItsEmptyArea(graph, child)) continue
    const at = on({ drawn }, child, px, py)
    if (containsPoint(at.x, at.y, child, graph, transformCache)) return child
  }
  return null
}

/**
 * The containers the selection opens: every ancestor of a selected layer inside the scope, so a
 * click reaches the siblings of selected layers, and a selected container itself, so hover and a
 * read-only click reach the layer under the point. A plain press inside a selected frame still
 * drags the frame, as in Figma, which `pressesSelection` in the Vue input decides. A selected group
 * or boolean stays closed: clicking inside it keeps it selected.
 */
function openedBySelection(
  graph: SceneGraph,
  selectedIds: ReadonlySet<string>,
  scopeId: string,
  framesOpen: boolean,
  enteredId: string | null
): Set<string> {
  const ancestors = new Set<string>()
  // An entered container is open whatever its kind, so a double-click into a board's frame
  // reaches its layers; its ancestors open with it.
  for (let id = enteredId; id && id !== scopeId && !ancestors.has(id);) {
    ancestors.add(id)
    id = graph.nodes.get(id)?.parentId ?? null
  }
  for (const id of selectedIds) {
    const node = graph.nodes.get(id)
    if (
      node &&
      node.childIds.length > 0 &&
      node.type !== 'GROUP' &&
      node.type !== 'BOOLEAN_OPERATION' &&
      // A board's frame stays closed when selected: a click inside keeps it selected.
      (framesOpen || node.type !== 'FRAME' || !isTopLevel(graph, node))
    )
      ancestors.add(id)
    let parentId = node?.parentId
    while (parentId && parentId !== scopeId && !ancestors.has(parentId)) {
      ancestors.add(parentId)
      parentId = graph.nodes.get(parentId)?.parentId
    }
  }
  return ancestors
}

/**
 * The layer a click selects, as in Figma. It walks from the scope down to the deepest layer under
 * the point and stops at the first layer that is not open. Top-level frames and sections with
 * layers and component sets are open, and so is every ancestor of the selection, so clicks reach
 * the siblings of selected layers. Where every layer under the point is open, a container opened
 * by the selection is selected, so is a top-level frame with auto layout, and a plain top-level
 * frame or a section is not.
 */
export interface SelectableHitOptions {
  /** Canvas units a leaf layer's box grows by, as Figma takes a click a few pixels outside. */
  pad?: number
  /** Whether top-level frames are looked into (a design) or selected whole (a board). */
  framesOpen?: boolean
  /** The container a double-click entered, open along with its ancestors. */
  enteredId?: string | null
  /**
   * Whether locked layers are hit, each standing in for everything inside it: a right-click
   * selects one, as in Figma, while a press and hover pass through it.
   */
  locked?: boolean
  /**
   * Where layers are drawn when that is not where they rest, as an open Motion timeline draws
   * them: each layer is hit where it is drawn, in the order they are drawn.
   */
  drawn?: DrawnPoint
}

export function hitTestSelectable(
  graph: SceneGraph,
  px: number,
  py: number,
  scopeId: string,
  selectedIds: ReadonlySet<string>,
  options: SelectableHitOptions = {}
): SceneNode | null {
  const { pad = 0, framesOpen = true, enteredId = null, locked = false } = options
  const drawn = options.drawn ?? tiltedPoints(graph)
  // A plain click: the walk takes an instance's empty area whatever its fill.
  const deepest = hitTestChildren(
    graph,
    px,
    py,
    scopeId,
    walkOf(graph, true, pad, true, locked, drawn)
  )
  if (!deepest) {
    const scope = graph.nodes.get(scopeId)
    return scope ? frameChildAt(graph, scope, px, py, framesOpen, locked, drawn) : null
  }

  const chain: SceneNode[] = []
  for (let node: SceneNode | undefined = deepest; node && node.id !== scopeId;) {
    chain.unshift(node)
    node = node.parentId ? graph.nodes.get(node.parentId) : undefined
  }

  const opened = openedBySelection(graph, selectedIds, scopeId, framesOpen, enteredId)

  for (const node of chain) {
    // A locked layer, hit only with `locked`, stands in for everything inside it.
    if (node.locked) return node
    if (!opened.has(node.id) && !opensByItself(graph, node, framesOpen)) return node
  }
  const last = chain.at(-1)
  if (!last) return null
  const frame = frameChildAt(graph, last, px, py, framesOpen, locked, drawn)
  if (frame) return frame
  if (ownsItsEmptyArea(graph, last)) return last
  return opened.has(last.id) && !opensByItself(graph, last, framesOpen) ? last : null
}

/** Whether a click looks into this container rather than selecting it; see `hitTestSelectable`. */
export function isOpenContainer(graph: SceneGraph, nodeId: string, framesOpen = true): boolean {
  const node = graph.nodes.get(nodeId)
  return node !== undefined && opensByItself(graph, node, framesOpen)
}

/**
 * The innermost open container under the point when every layer there is open: a marquee starting
 * here selects that container's layers, as in Figma.
 */
export function hitTestOpenContainer(
  graph: SceneGraph,
  px: number,
  py: number,
  scopeId: string
): SceneNode | null {
  const deepest = hitTestChildren(graph, px, py, scopeId, walkOf(graph, true))
  for (let node: SceneNode | undefined = deepest ?? undefined; node && node.id !== scopeId;) {
    if (!opensByItself(graph, node) || ownsItsEmptyArea(graph, node)) return null
    node = node.parentId ? graph.nodes.get(node.parentId) : undefined
  }
  return deepest
}

/** Whether the point lies inside the node's bounds as they are drawn: turned, flipped, and tilted. */
export function isPointInNode(graph: SceneGraph, nodeId: string, px: number, py: number): boolean {
  const node = graph.nodes.get(nodeId)
  if (!node) return false
  const at = on({ drawn: tiltedPoints(graph) }, node, px, py)
  return containsPoint(at.x, at.y, node, graph, new Map())
}

/** Which layers take a drop, and which are only looked through, as in Figma. */
interface DropRules {
  takes: (node: SceneNode) => boolean
  passThrough: ReadonlySet<NodeType>
}

const LAYER_TARGETS = new Set<NodeType>(['FRAME', 'SECTION', 'COMPONENT', 'INSTANCE', 'SLIDE'])
const COMPONENT_TARGETS = new Set<NodeType>(['FRAME', 'SECTION', 'INSTANCE', 'SLIDE'])

function dropRules(options: DropTargetOptions): DropRules {
  const { componentSetIds } = options
  if (!componentSetIds) {
    return {
      takes: (node) => LAYER_TARGETS.has(node.type),
      passThrough: new Set([...SLIDE_HOLDER_TYPES, 'GROUP', 'COMPONENT_SET'])
    }
  }
  // Components never go into other components, and a set only takes back its own variants.
  return {
    takes: (node) =>
      COMPONENT_TARGETS.has(node.type) ||
      (node.type === 'COMPONENT_SET' && componentSetIds.has(node.id)),
    passThrough: new Set([...SLIDE_HOLDER_TYPES, 'GROUP'])
  }
}

function dropTargetIn(
  graph: SceneGraph,
  parent: SceneNode,
  excludeIds: ReadonlySet<string>,
  rules: DropRules,
  holds: (node: SceneNode) => boolean
): SceneNode | null {
  // A clipped-away part of a child is not under the cursor.
  if (clipsChildren(parent) && !holds(parent)) return null

  const order = paintOrder(parent)
  for (let i = order.length - 1; i >= 0; i--) {
    const childId = order[i]
    if (excludeIds.has(childId)) continue
    const child = graph.nodes.get(childId)
    if (!child || child.internalOnly || !child.visible || child.locked) continue
    const target = rules.takes(child)
    if (!target && !rules.passThrough.has(child.type)) continue

    const deeper = dropTargetIn(graph, child, excludeIds, rules, holds)
    if (deeper) return deeper
    if (target && holds(child)) return child
  }

  return null
}

export interface DropTargetOptions {
  /**
   * Set when the dropped layers are all main components: the component sets they come from.
   * Components then go only into frames, sections, instances, and those sets.
   */
  componentSetIds?: ReadonlySet<string>
}

/**
 * The topmost unlocked frame, section, component, or instance under the point, in its rotated
 * shape and inside its clipping ancestors. Groups and component sets are looked through but never
 * returned, except that a set takes dropped components; locked layers and their contents are
 * skipped.
 */
export function hitTestDropTarget(
  graph: SceneGraph,
  px: number,
  py: number,
  excludeIds: ReadonlySet<string>,
  scopeId?: string,
  options: DropTargetOptions = {}
): SceneNode | null {
  const scope = graph.nodes.get(scopeId ?? graph.rootId)
  if (!scope) return null
  const transformCache = new Map<string, boolean>()
  const drawn = tiltedPoints(graph)
  return dropTargetIn(graph, scope, excludeIds, dropRules(options), (node) => {
    const at = on({ drawn }, node, px, py)
    return containsPoint(at.x, at.y, node, graph, transformCache)
  })
}
