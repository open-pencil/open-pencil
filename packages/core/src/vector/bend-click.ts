import type { HandleMirroring, VectorNetwork } from '@open-pencil/scene-graph'
import { KAPPA } from '@open-pencil/scene-graph/geometry'
import type { Vector } from '@open-pencil/scene-graph/primitives'

import { findAllHandles, mirrorHandle } from './bezier'

/** Figma: a handle a Bend click adds is this share of the distance to the point it faces (κ/√2). */
const BEND_CLICK_SHARE = KAPPA / Math.SQRT2
/** Below this a length or a unitless direction counts as zero. */
const EPSILON = 1e-6

export type BendClickHandle = {
  segmentIndex: number
  tangentField: 'tangentStart' | 'tangentEnd'
  tangent: Vector
}

export type BendClick = { handles: BendClickHandle[]; mirroring: HandleMirroring }

const isZero = (v: Vector) => Math.hypot(v.x, v.y) < EPSILON

/**
 * What a click with Figma's Bend tool does to a point. A point with every handle out becomes a
 * corner, and a point with one of two handles out gets the other as its mirror. A corner gets
 * smooth handles: across the corner, leaning toward the nearer neighbour, each a fixed share of
 * the distance to the point it faces, or the mirror image of the far handle on an end point.
 * Returns null when the click changes nothing, as on a point in a straight line or one where
 * three or more segments meet.
 */
export function bendClickHandles(network: VectorNetwork, vertexIndex: number): BendClick | null {
  const vertex = network.vertices.at(vertexIndex)
  if (!vertex) return null
  const handles = findAllHandles(network, vertexIndex).map((h) => ({
    ...h,
    tangent: network.segments[h.segmentIndex][h.tangentField]
  }))
  const out = handles.filter((h) => !isZero(h.tangent))

  if (out.length === handles.length) {
    if (handles.length === 0) return null
    return {
      handles: handles.map((h) => ({ ...h, tangent: { x: 0, y: 0 } })),
      mirroring: 'NONE'
    }
  }

  if (handles.length === 2) {
    if (out.length === 1) {
      const [from] = out
      const missing = handles.find((h) => h !== from)
      const tangent = mirrorHandle(from.tangent, 'ANGLE_AND_LENGTH')
      if (!missing || !tangent) return null
      return {
        handles: [{ ...missing, tangent }],
        mirroring: 'ANGLE_AND_LENGTH'
      }
    }
    return smoothCorner(network, vertex, handles)
  }

  if (handles.length === 1) return smoothEnd(network, vertex, handles[0])
  return null
}

type VertexHandle = ReturnType<typeof findAllHandles>[number]

function smoothCorner(
  network: VectorNetwork,
  vertex: Vector,
  [a, b]: VertexHandle[]
): BendClick | null {
  const toA = offset(vertex, network.vertices[a.neighborIndex])
  const toB = offset(vertex, network.vertices[b.neighborIndex])
  const lengthA = Math.hypot(toA.x, toA.y)
  const lengthB = Math.hypot(toB.x, toB.y)
  if (lengthA < EPSILON || lengthB < EPSILON) return null
  // A point between two neighbours in a straight line stays as it is.
  const cross = (toA.x * toB.y - toA.y * toB.x) / (lengthA * lengthB)
  const dot = (toA.x * toB.x + toA.y * toB.y) / (lengthA * lengthB)
  if (Math.abs(cross) < EPSILON && dot < 0) return null
  // Across the corner: toB / lengthB² − toA / lengthA², scaled by lengthA·lengthB / (lengthA +
  // lengthB) so it has no units and the cutoff holds at any size. It is zero only when both
  // neighbours sit at the same place.
  const unitA = { x: toA.x / lengthA, y: toA.y / lengthA }
  const unitB = { x: toB.x / lengthB, y: toB.y / lengthB }
  const across = {
    x: (unitB.x * lengthA - unitA.x * lengthB) / (lengthA + lengthB),
    y: (unitB.y * lengthA - unitA.y * lengthB) / (lengthA + lengthB)
  }
  const acrossLength = Math.hypot(across.x, across.y)
  if (acrossLength < EPSILON) return null
  const unit = { x: across.x / acrossLength, y: across.y / acrossLength }
  const towardA = -BEND_CLICK_SHARE * lengthA
  const towardB = BEND_CLICK_SHARE * lengthB
  return {
    handles: [
      { ...a, tangent: { x: unit.x * towardA, y: unit.y * towardA } },
      { ...b, tangent: { x: unit.x * towardB, y: unit.y * towardB } }
    ],
    mirroring: 'ANGLE'
  }
}

function smoothEnd(network: VectorNetwork, vertex: Vector, end: VertexHandle): BendClick | null {
  const segment = network.segments[end.segmentIndex]
  const neighbour = network.vertices[end.neighborIndex]
  const far = end.tangentField === 'tangentStart' ? segment.tangentEnd : segment.tangentStart
  const toNeighbour = offset(vertex, neighbour)
  const length = Math.hypot(toNeighbour.x, toNeighbour.y)
  if (length < EPSILON) return null
  if (isZero(far)) {
    const tangent = {
      x: toNeighbour.x * BEND_CLICK_SHARE,
      y: toNeighbour.y * BEND_CLICK_SHARE
    }
    return { handles: [{ ...end, tangent }], mirroring: 'NONE' }
  }
  // The far handle reflected across the segment's perpendicular bisector, so the curve is symmetric.
  const axis = { x: toNeighbour.x / length, y: toNeighbour.y / length }
  const along = far.x * axis.x + far.y * axis.y
  const tangent = { x: far.x - 2 * along * axis.x, y: far.y - 2 * along * axis.y }
  return { handles: [{ ...end, tangent }], mirroring: 'NONE' }
}

const offset = (from: Vector, to: Vector): Vector => ({ x: to.x - from.x, y: to.y - from.y })
