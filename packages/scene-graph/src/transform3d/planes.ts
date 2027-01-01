import { getNodeLocalMatrix } from '../coordinate'
import type { SceneGraph } from '../graph'
import { paintOrder } from '../layout/stacking'
import Matrix from '../matrix'
import type { Vector } from '../primitives'
import type { SceneNode } from '../types'
import {
  drawnPlace,
  hasOwnPlane,
  joinsSpace,
  pathTo,
  planeShows,
  pointOnDrawnLayer,
  sharesSpace,
  spaceMatrix,
  type LayerPlacement,
  type LayerTilt
} from './drawn'
import { inFrontOfViewer, keptSide } from './projection'
import { flattened, type Mat4 } from './space'

type Nodes = Pick<SceneGraph, 'getNode'>

/** A plane of a shared space: a container with the flat layers in it, or a layer turned in it. */
export interface SpacePlane {
  node: SceneNode
  /** The layer's own axes in the space, in the axes of the parent of its outermost container. */
  space: Mat4
  /** Applied in those axes, over the layer's own place, as `layerTilt` is in its parent's. */
  tilt: LayerTilt
}

/** The planes of the space `root` and the spaces joined to it make, in paint order. */
export function spacePlanes(
  nodes: Nodes,
  root: SceneNode,
  placeOf: LayerPlacement = getNodeLocalMatrix
): SpacePlane[] {
  const planes: SpacePlane[] = []
  const add = (node: SceneNode) => {
    const space = spaceMatrix(nodes, node, placeOf)
    const unplace = Matrix.invert(placeOf(node))
    const matrix = unplace ? Matrix.multiply(flattened(space), unplace) : Matrix.identity()
    const tilt = { matrix, shows: unplace !== null && planeShows(node, space) }
    planes.push({ node, space, tilt })
    if (!sharesSpace(node)) return
    for (const id of paintOrder(node)) {
      const child = nodes.getNode(id)
      if (child?.visible && joinsSpace(nodes, child) && hasOwnPlane(nodes, child)) add(child)
    }
  }
  add(root)
  return planes
}

/** One side of a line across a layer, in its own axes, where `a·x + b·y + c` is not negative. */
export interface PlaneCut {
  line: [a: number, b: number, c: number]
  /** Whether the side kept is the nearer one, drawn over the layer that cut it. */
  nearer: boolean
}

/** A plane, or the part of one left where others cross it. */
export interface PlanePiece {
  plane: SpacePlane
  /** The part's outline, in the layer's own axes. */
  outline: Vector[]
  cuts: PlaneCut[]
  /** The outline of the whole plane. */
  whole: Vector[]
}

/** How far apart, in pixels, two planes still count as one, drawn in paint order. */
const LEVEL = 0.01

/** The plane a layer lies in, as coefficients that give a point's distance from it, toward us. */
function planeOf({ space: m }: SpacePlane): [number, number, number, number] {
  const columns = [0, 1, 3].map((at) => [m[at], m[at + 4], m[at + 8], m[at + 12]])
  const minor = (...rows: [number, number, number]) => {
    const [[a, b, c], [d, e, f], [g, h, i]] = rows.map((row) => columns.map((each) => each[row]))
    return a * (e * i - f * h) - b * (d * i - f * g) + c * (d * h - e * g)
  }
  const [x, y, z, w] = [minor(1, 2, 3), -minor(0, 2, 3), minor(0, 1, 3), -minor(0, 1, 2)]
  const length = Math.hypot(x, y, z) * (z < 0 ? -1 : 1)
  return [x / length, y / length, z / length, w / length]
}

/** The side of a plane's outline a cut keeps. */
export const keptBy = (outline: readonly Vector[], { line: [a, b, c] }: PlaneCut): Vector[] =>
  keptSide(outline, ({ x, y }) => a * x + b * y + c)

function cutBy(piece: PlanePiece, cut: PlaneCut): PlanePiece {
  return { ...piece, outline: keptBy(piece.outline, cut), cuts: [...piece.cuts, cut] }
}

/** `pieces` sorted by what `divider`'s plane leaves behind it, in it, and before it. */
function divide(divider: PlanePiece, pieces: readonly PlanePiece[]) {
  const [a, b, c, d] = planeOf(divider.plane)
  const behind: PlanePiece[] = []
  const level = [divider]
  const before: PlanePiece[] = []
  for (const piece of pieces) {
    const m = piece.plane.space
    const along = (at: number) => a * m[at] + b * m[at + 4] + c * m[at + 8] + d * m[at + 12]
    const line: PlaneCut['line'] = [along(0), along(1), along(3)]
    let [nearest, farthest] = [0, 0]
    for (const { x, y } of piece.outline) {
      const depth = m[12] * x + m[13] * y + m[15]
      const distance = (line[0] * x + line[1] * y + line[2]) / depth
      nearest = Math.max(nearest, distance)
      farthest = Math.min(farthest, distance)
    }
    if (nearest <= LEVEL && farthest >= -LEVEL) level.push(piece)
    else if (farthest >= -LEVEL) before.push(piece)
    else if (nearest <= LEVEL) behind.push(piece)
    else {
      behind.push(cutBy(piece, { line: [-line[0], -line[1], -line[2]], nearer: false }))
      before.push(cutBy(piece, { line, nearer: true }))
    }
  }
  return { behind, level, before }
}

/**
 * The planes that show, farthest first, split where they cross, so drawing them in order covers
 * each by what is nearer. `boundsOf` gives the box a plane's layer draws in, in its own axes.
 */
export function backToFront(
  planes: readonly SpacePlane[],
  boundsOf: (plane: SpacePlane) => { minX: number; minY: number; maxX: number; maxY: number }
): PlanePiece[] {
  const pieces: PlanePiece[] = []
  for (const plane of planes) {
    if (!plane.tilt.shows) continue
    const { minX, minY, maxX, maxY } = boundsOf(plane)
    const box = [
      { x: minX, y: minY },
      { x: maxX, y: minY },
      { x: maxX, y: maxY },
      { x: minX, y: maxY }
    ]
    const outline = inFrontOfViewer(flattened(plane.space), box)
    if (outline.length > 2) pieces.push({ plane, outline, cuts: [], whole: outline })
  }
  const sorted: PlanePiece[] = []
  // Divided by a stack rather than by recursion, which a long row of layers would take too deep.
  const stack: PlanePiece[][] = [pieces]
  for (let group = stack.pop(); group; group = stack.pop()) {
    if (group.length === 0) continue
    const [first, ...others] = group
    if (others.length === 0) {
      sorted.push(first)
      continue
    }
    const { behind, level, before } = divide(first, others)
    if (behind.length === 0) {
      for (const piece of level) sorted.push(piece)
      stack.push(before)
    } else {
      stack.push(before)
      for (const piece of level.toReversed()) stack.push([piece])
      stack.push(behind)
    }
  }
  return sorted
}

/** A layer in a plane of its own, and the containers of its space that hold it. */
export interface SpaceLayer {
  node: SceneNode
  /** Outermost first, without the container asked about. */
  holders: SceneNode[]
}

/** The planes of a container's space that a point on the page falls on, nearest first. */
export function spaceLayersAt(nodes: Nodes, root: SceneNode, point: Vector): SpaceLayer[] {
  let outermost = root
  for (;;) {
    const parent = outermost.parentId ? nodes.getNode(outermost.parentId) : undefined
    if (!parent || !joinsSpace(nodes, outermost)) break
    outermost = parent
  }
  const around = outermost.parentId ? nodes.getNode(outermost.parentId) : undefined
  const at = around ? pointOnDrawnLayer(drawnPlace(nodes, around), point) : point
  if (!at) return []
  const hit: { node: SceneNode; depth: number; order: number }[] = []
  for (const [order, { node, space: m, tilt }] of spacePlanes(nodes, root).entries()) {
    const on = pointOnDrawnLayer({ matrix: flattened(m), shows: tilt.shows }, at)
    if (!on) continue
    const depth = (m[8] * on.x + m[9] * on.y + m[11]) / (m[12] * on.x + m[13] * on.y + m[15])
    hit.push({ node, depth, order })
  }
  hit.sort((one, other) =>
    Math.abs(one.depth - other.depth) > LEVEL ? other.depth - one.depth : other.order - one.order
  )
  return hit.map(({ node }) => ({
    node,
    holders: node === root ? [] : pathTo(nodes, node, root.id).slice(0, -1)
  }))
}
