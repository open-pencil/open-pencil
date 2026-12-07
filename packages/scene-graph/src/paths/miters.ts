import type { Vector } from '../primitives'
import type { StrokeJoin, VectorNetwork } from '../types'
import { forEachChainStep, sideLeavingDirection, walkLoop, type LoopRun } from './loop'
import { joinedSegmentPairs, leavingDirection, strokeRuns } from './network'

type CornerVisitor = (vertex: number, a: Vector, b: Vector) => void

/**
 * How far past half the stroke the sharpest mitered corner reaches, as a multiple: a corner of
 * angle θ mitres out to 1/sin(θ/2), unless that passes the miter limit and it bevels instead.
 * A stroke drawn `alongRuns` joins only the corners inside its runs; otherwise it joins those
 * {@link joinedSegmentPairs} names and each turn of a region's outline.
 */
export function miterRatio(
  network: VectorNetwork,
  alongRuns: boolean,
  join: StrokeJoin | undefined,
  limit = 4
): number {
  let ratio = 1
  const visit: CornerVisitor = (vertex, a, b) => {
    if ((network.vertices[vertex].strokeJoin ?? join ?? 'MITER') !== 'MITER') {
      return
    }
    const miter = miterOf(a, b)
    if (miter <= limit) {
      ratio = Math.max(ratio, miter)
    }
  }
  if (alongRuns) {
    visitRunCorners(network, visit)
  } else {
    visitOutlineCorners(network, visit)
  }
  return ratio
}

function visitRunCorners(network: VectorNetwork, visit: CornerVisitor): void {
  for (const run of strokeRuns(network.segments)) {
    visitChainCorners(network, run, run.closed, visit)
  }
}

function visitOutlineCorners(network: VectorNetwork, visit: CornerVisitor): void {
  for (const [vertex, first, second] of joinedSegmentPairs(network)) {
    visit(
      vertex,
      leavingDirection(network, first, vertex),
      leavingDirection(network, second, vertex)
    )
  }
  for (const region of network.regions) {
    for (const loop of region.loops) {
      const { runs, closed } = walkLoop(loop, network.segments)
      for (const run of runs) {
        visitChainCorners(network, run, closed, visit)
      }
    }
  }
}

function visitChainCorners(
  network: VectorNetwork,
  { start, segments: chain }: LoopRun,
  closed: boolean,
  visit: CornerVisitor
): void {
  if (chain.length < 2 && !closed) {
    return
  }
  let firstForward = true
  let previous = -1
  let previousForward = true
  forEachChainStep(start, chain, network.segments, (index, forward) => {
    if (previous === -1) {
      firstForward = forward
    } else {
      visitTurn(network, previous, previousForward, index, forward, visit)
    }
    previous = index
    previousForward = forward
  })
  if (closed && previous !== -1) {
    visitTurn(network, previous, previousForward, chain[0], firstForward, visit)
  }
}

function visitTurn(
  network: VectorNetwork,
  arriving: number,
  arrivingForward: boolean,
  leaving: number,
  leavingForward: boolean,
  visit: CornerVisitor
): void {
  const segment = network.segments[leaving]
  visit(
    leavingForward ? segment.start : segment.end,
    sideLeavingDirection(network, arriving, arrivingForward ? 'end' : 'start'),
    sideLeavingDirection(network, leaving, leavingForward ? 'start' : 'end')
  )
}

function miterOf(a: Vector, b: Vector): number {
  const lengths = Math.hypot(a.x, a.y) * Math.hypot(b.x, b.y)
  if (lengths === 0) {
    return 1
  }
  const angle = Math.acos(Math.max(-1, Math.min(1, (a.x * b.x + a.y * b.y) / lengths)))
  return 1 / Math.sin(angle / 2)
}
