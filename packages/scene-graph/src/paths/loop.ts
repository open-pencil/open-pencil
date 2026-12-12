import type { Vector } from '../primitives'
import type { VectorNetwork, VectorSegment } from '../types'

/** Segments of a walked loop drawn one after another from `start`, without lifting the pen. */
export interface LoopRun {
  start: number
  segments: number[]
}

export interface LoopWalk {
  runs: LoopRun[]
  closed: boolean
}

/**
 * Walks one region loop as it is drawn. It starts at the end of its first segment away from the
 * second, as a loop's stored order runs; a segment that does not continue from the last starts a
 * new run at its own start, and the loop closes only when one run comes back to where it started.
 */
export function walkLoop(loop: number[], segments: VectorSegment[]): LoopWalk {
  if (loop.length === 0) {
    return { runs: [], closed: false }
  }
  const first = segments[loop[0]]
  const second = loop.length > 1 ? segments[loop[1]] : null
  const secondMeetsStart = second?.start === first.start || second?.end === first.start
  const secondMeetsEnd = second?.start === first.end || second?.end === first.end
  const start = !second || secondMeetsEnd || !secondMeetsStart ? first.start : first.end
  let current = start
  let run: LoopRun = { start, segments: [] }
  const runs = [run]
  for (const index of loop) {
    const segment = segments[index]
    const connected = segment.start === current || segment.end === current
    if (!connected) {
      run = { start: segment.start, segments: [] }
      runs.push(run)
      current = segment.start
    }
    run.segments.push(index)
    current = segment.start === current ? segment.end : segment.start
  }
  return { runs, closed: runs.length === 1 && current === start }
}

/**
 * Calls `step` with each segment of a chain drawn from `start`, each one leaving where the last
 * arrived, and whether it is drawn from its own start.
 */
export function forEachChainStep(
  start: number,
  chain: readonly number[],
  segments: readonly VectorSegment[],
  step: (index: number, forward: boolean) => void
): void {
  let current = start
  for (const index of chain) {
    const segment = segments[index]
    const forward = segment.start === current
    current = forward ? segment.end : segment.start
    step(index, forward)
  }
}

/**
 * The direction segment `index` leaves its `side` end in: along its handle there, or with that
 * handle collapsed, toward the far end's control point, as a cubic leaves toward its next distinct
 * control point; a straight segment leaves along its chord. A segment from a vertex to itself
 * leaves it once from each side.
 */
export function sideLeavingDirection(
  network: Pick<VectorNetwork, 'vertices' | 'segments'>,
  index: number,
  side: 'start' | 'end'
): Vector {
  const segment = network.segments[index]
  const atStart = side === 'start'
  const handle = atStart ? segment.tangentStart : segment.tangentEnd
  if (handle.x !== 0 || handle.y !== 0) {
    return handle
  }
  const from = network.vertices[atStart ? segment.start : segment.end]
  const to = network.vertices[atStart ? segment.end : segment.start]
  const farHandle = atStart ? segment.tangentEnd : segment.tangentStart
  const control = { x: to.x + farHandle.x - from.x, y: to.y + farHandle.y - from.y }
  if (control.x !== 0 || control.y !== 0) {
    return control
  }
  return { x: to.x - from.x, y: to.y - from.y }
}
