import type { Vector } from '../primitives'
import type { StrokeJoin, VectorNetwork } from '../types'
import { sideLeavingDirection, walkLoop, type LoopStep } from './loop'
import { joinedSegmentPairs, leavingDirection } from './network'

interface Corner {
  vertex: number
  a: Vector
  b: Vector
}

/**
 * How far past half the stroke the sharpest mitered corner reaches, as a multiple: a corner of
 * angle θ mitres out to 1/sin(θ/2), unless that passes the miter limit and it bevels instead.
 */
export function miterRatio(
  network: VectorNetwork,
  join: StrokeJoin | undefined,
  limit = 4
): number {
  let ratio = 1
  for (const { vertex, a, b } of strokeCorners(network)) {
    if ((network.vertices[vertex].strokeJoin ?? join ?? 'MITER') !== 'MITER') {
      continue
    }
    const miter = miterOf(a, b)
    if (miter <= limit) {
      ratio = Math.max(ratio, miter)
    }
  }
  return ratio
}

/**
 * The corners a stroke joins: the pairs {@link joinedSegmentPairs} names, and each turn a region's
 * loop takes from one segment into the next. Open runs stop at a junction of three or more
 * segments and take caps there, so only a loop passing through one turns at it.
 */
function* strokeCorners(network: VectorNetwork): Generator<Corner> {
  for (const [vertex, first, second] of joinedSegmentPairs(network)) {
    const a = leavingDirection(network, first, vertex)
    const b = leavingDirection(network, second, vertex)
    yield { vertex, a, b }
  }
  for (const region of network.regions) {
    for (const loop of region.loops) {
      yield* loopCorners(network, loop)
    }
  }
}

function* loopCorners(network: VectorNetwork, loop: number[]): Generator<Corner> {
  const { runs, closed } = walkLoop(loop, network.segments)
  for (const { steps } of runs) {
    for (let position = 1; position < steps.length; position++) {
      yield turnBetween(network, steps[position - 1], steps[position])
    }
  }
  if (closed) {
    const { steps } = runs[0]
    yield turnBetween(network, steps[steps.length - 1], steps[0])
  }
}

function turnBetween(network: VectorNetwork, arriving: LoopStep, leaving: LoopStep): Corner {
  const segment = network.segments[leaving.index]
  return {
    vertex: leaving.forward ? segment.start : segment.end,
    a: sideLeavingDirection(network, arriving.index, arriving.forward ? 'end' : 'start'),
    b: sideLeavingDirection(network, leaving.index, leaving.forward ? 'start' : 'end')
  }
}

function miterOf(a: Vector, b: Vector): number {
  const lengths = Math.hypot(a.x, a.y) * Math.hypot(b.x, b.y)
  if (lengths === 0) {
    return 1
  }
  const angle = Math.acos(Math.max(-1, Math.min(1, (a.x * b.x + a.y * b.y) / lengths)))
  return 1 / Math.sin(angle / 2)
}
