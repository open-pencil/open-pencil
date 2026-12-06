import { compact } from 'es-toolkit'

import type { Rect, Vector } from '../primitives'
import { MinHeap } from './heap'
import { along, EPSILON, straightPieces, type ConnectorPiece } from './pieces'
import {
  attachment,
  opposite,
  OUTWARD,
  SIDES,
  type ConnectorRouteEnd,
  type ConnectorSide
} from './sides'

/** How far an elbow runs out of a layer before it may turn, unless the layers are closer. */
export const ELBOW_STUB = 48
/** What a turn costs against length, so that of two equally long routes the simpler wins. */
const BEND_COST = 1
/** What a run off the line midway between the layers costs, so turns land on that line. */
const OFF_MIDLINE_COST = 0.01

const DIRECTIONS: readonly Vector[] = SIDES.map((side) => OUTWARD[side])

/** How far `other` lies past `box`'s `side`: negative when it is not ahead of that side. */
function gapTowards(box: Rect, other: Rect, side: ConnectorSide): number {
  const { x, y } = OUTWARD[side]
  if (x > 0) return other.x - (box.x + box.width)
  if (x < 0) return box.x - (other.x + other.width)
  if (y > 0) return other.y - (box.y + box.height)
  return box.y - (other.y + other.height)
}

/** How far an elbow runs out of `box` by `side` before turning: its stub, or half the gap. */
function stubLength(box: Rect, other: Rect, side: ConnectorSide): number {
  const gap = gapTowards(box, other, side)
  return gap > 0 ? Math.min(ELBOW_STUB, gap / 2) : ELBOW_STUB
}

/** The line midway between two boxes along one axis, when they do not overlap on it. */
function midline(a0: number, a1: number, b0: number, b1: number): number | null {
  if (a1 < b0) return (a1 + b0) / 2
  if (b1 < a0) return (b1 + a0) / 2
  return null
}

export function crossesBox(from: Vector, to: Vector, box: Rect | null): boolean {
  if (!box) return false
  const x0 = Math.min(from.x, to.x)
  const x1 = Math.max(from.x, to.x)
  const y0 = Math.min(from.y, to.y)
  const y1 = Math.max(from.y, to.y)
  return x1 > box.x && x0 < box.x + box.width && y1 > box.y && y0 < box.y + box.height
}

function asBox(end: ConnectorRouteEnd): Rect {
  return end.box ?? { x: end.point.x, y: end.point.y, width: 0, height: 0 }
}

/**
 * Other layers an elbow keeps out of, already grown by the room it keeps from them, the extra lines
 * it may run on around them, what a turn costs on such a route, and the sides each end may take
 * besides its usual one.
 */
export interface ElbowAvoidance {
  obstacles: Rect[]
  /** Room around other layers that a route may run through, at `nearCost` for each unit it runs. */
  near: Rect[]
  nearCost: number
  xs: number[]
  ys: number[]
  bendCost: number
  sides: [readonly ConnectorSide[], readonly ConnectorSide[]]
}

const NO_AVOIDANCE: ElbowAvoidance = {
  obstacles: [],
  near: [],
  nearCost: 0,
  xs: [],
  ys: [],
  bendCost: BEND_COST,
  sides: [[], []]
}

/**
 * The most grid cells a route around other layers searches, about 16 MB of step penalties; past
 * it the elbow keeps its usual route.
 */
const MAX_AVOID_CELLS = 1_000_000
/** What leaving or arriving by another side than the usual one costs, so the usual one wins a tie. */
const OTHER_SIDE_COST = 0.001

/**
 * How far an elbow can run from `at` by `side` before it meets an obstacle: negative when `at`
 * is inside one, Infinity when nothing is ahead.
 */
function freeAhead(at: Vector, side: ConnectorSide, obstacles: Rect[]): number {
  let free = Infinity
  const point = { x: at.x, y: at.y, width: 0, height: 0 }
  const across = OUTWARD[side].x === 0
  for (const box of obstacles) {
    const covers = across
      ? at.x > box.x && at.x < box.x + box.width
      : at.y > box.y && at.y < box.y + box.height
    if (!covers) continue
    const inside = across
      ? at.y > box.y && at.y < box.y + box.height
      : at.x > box.x && at.x < box.x + box.width
    if (inside) return -1
    const gap = gapTowards(point, box, side)
    if (gap >= 0) free = Math.min(free, gap)
  }
  return free
}

/** Where an elbow may leave or arrive: by a side, to the end of its stub, at a cost. */
interface Stub {
  side: ConnectorSide
  point: Vector
  cost: number
}

/**
 * The candidate lines an elbow may run on: the stubs' ends, the boxes' centres, lines a stub's
 * length outside each box, the lines midway between the boxes, and lines around other layers.
 */
interface Grid {
  xs: number[]
  ys: number[]
  midX: number | null
  midY: number | null
  starts: Stub[]
  ends: Stub[]
  obstacles: Rect[]
  near: Rect[]
  nearCost: number
  bendCost: number
  /**
   * Whether the search heads for the end stubs, by the distance left to them: a route around other
   * layers searches a large grid. The usual route searches every cheaper state first, as the routes
   * Figma derives are matched by the order ties are met in.
   */
  guided: boolean
}

function stubsOf(
  end: ConnectorRouteEnd,
  other: ConnectorRouteEnd,
  usual: ConnectorSide,
  others: readonly ConnectorSide[],
  gap: number,
  avoidance: ElbowAvoidance
): Stub[] {
  const sides = [usual, ...others.filter((side) => side !== usual)]
  const stubs = sides.map((side, index) => {
    const at = attachment(end, side)
    const free = freeAhead(at, side, avoidance.obstacles)
    const usualLength = end.box ? stubLength(end.box, asBox(other), side) : 0
    // A stub stops halfway to a layer in its way, though not short of where the line is drawn.
    const length =
      end.box && free !== Infinity ? Math.min(usualLength, Math.max(gap, free / 2)) : usualLength
    return {
      side,
      point: along(at, OUTWARD[side], length),
      cost: index === 0 ? 0 : length + OTHER_SIDE_COST,
      // Where the line starts or ends would be within an obstacle's margin.
      blocked: free < gap
    }
  })
  const open = stubs.filter((stub) => !stub.blocked)
  return (open.length > 0 ? open : stubs).map(({ side, point, cost }) => ({ side, point, cost }))
}

function elbowGrid(
  start: ConnectorRouteEnd,
  end: ConnectorRouteEnd,
  [startSide, endSide]: [ConnectorSide, ConnectorSide],
  [startGap, endGap]: [number, number],
  avoidance: ElbowAvoidance
): Grid {
  const a = asBox(start)
  const b = asBox(end)
  const starts = stubsOf(start, end, startSide, avoidance.sides[0], startGap, avoidance)
  const ends = stubsOf(end, start, endSide, avoidance.sides[1], endGap, avoidance)
  // Every stub's length counts when the sides compete; the usual sides' stubs alone need not.
  if (starts.length > 1 || ends.length > 1) {
    for (const [stubs, routeEnd] of [
      [starts, start],
      [ends, end]
    ] as const) {
      const usual = stubs[0]
      const at = attachment(routeEnd, usual.side)
      usual.cost = Math.hypot(usual.point.x - at.x, usual.point.y - at.y)
    }
  }
  const midX = midline(a.x, a.x + a.width, b.x, b.x + b.width)
  const midY = midline(a.y, a.y + a.height, b.y, b.y + b.height)
  const xs = new Set([...starts, ...ends].map((stub) => stub.point.x))
  const ys = new Set([...starts, ...ends].map((stub) => stub.point.y))
  for (const box of [start.box, end.box]) {
    if (!box) continue
    xs.add(box.x - ELBOW_STUB)
      .add(box.x + box.width + ELBOW_STUB)
      .add(box.x + box.width / 2)
    ys.add(box.y - ELBOW_STUB)
      .add(box.y + box.height + ELBOW_STUB)
      .add(box.y + box.height / 2)
  }
  if (midX !== null) xs.add(midX)
  if (midY !== null) ys.add(midY)
  for (const x of avoidance.xs) xs.add(x)
  for (const y of avoidance.ys) ys.add(y)
  return {
    xs: [...xs].sort((p, q) => p - q),
    ys: [...ys].sort((p, q) => p - q),
    midX,
    midY,
    starts,
    ends,
    obstacles: [...compact([start.box, end.box]), ...avoidance.obstacles],
    near: avoidance.near,
    nearCost: avoidance.nearCost,
    bendCost: avoidance.bendCost,
    guided: avoidance.obstacles.length > 0
  }
}

interface GridState {
  cost: number
  /** Breaks ties between equal routes towards larger coordinates, as Figma goes round below. */
  tie: number
  i: number
  j: number
  direction: number
  previous: GridState | null
  /** The stub a walk left by, set on its first state. */
  start?: Stub
  /** The stub a finished walk arrived at. */
  end?: Stub
  /** The least a walk on through this state can cost: its cost, and on a guided search more. */
  bound?: number
}

/** Pops the cheapest state first, or on a guided search the one with the lowest bound, as A* does. */
function sooner(a: GridState, b: GridState): boolean {
  if (a.bound === undefined || b.bound === undefined) return cheaper(a, b)
  // Compared in whole steps of EPSILON, so values within it of each other order consistently.
  const bounds = step(a.bound) - step(b.bound)
  if (bounds !== 0) return bounds < 0
  // Of states as promising, the one further along goes first, so a guided search runs to the end
  // rather than widening across routes that cost the same.
  const costs = step(a.cost) - step(b.cost)
  if (costs !== 0) return costs > 0
  return a.tie < b.tie
}

function step(value: number): number {
  return Math.round(value / EPSILON)
}

function cheaper(a: Pick<GridState, 'cost' | 'tie'>, b: Pick<GridState, 'cost' | 'tie'>): boolean {
  return a.cost < b.cost - EPSILON || (Math.abs(a.cost - b.cost) <= EPSILON && a.tie < b.tie)
}

/** The first index of sorted `values` whose value is greater than `limit`. */
function firstAbove(values: number[], limit: number): number {
  let low = 0
  let high = values.length
  while (low < high) {
    const middle = (low + high) >> 1
    if (values[middle] > limit) high = middle
    else low = middle + 1
  }
  return low
}

/** The first index of sorted `values` whose value is at least `limit`. */
function firstFrom(values: number[], limit: number): number {
  let low = 0
  let high = values.length
  while (low < high) {
    const middle = (low + high) >> 1
    if (values[middle] >= limit) high = middle
    else low = middle + 1
  }
  return low
}

/**
 * What each run between neighbouring grid points costs besides its length: Infinity through a
 * box, `nearCost` for each unit near another layer, else nothing. `across[i * ys + j]` is the run
 * from `(i, j)` to `(i + 1, j)`, `along[i * ys + j]` the run from `(i, j)` to `(i, j + 1)`. Each
 * box marks only the runs inside it, found by search on the sorted lines, so a grid among many
 * layers costs no more per step than one among few.
 */
interface Penalties {
  across: Float64Array
  along: Float64Array
}

function stepPenalties(grid: Grid): Penalties {
  const columns = grid.xs.length
  const rows = grid.ys.length
  const penalties = {
    across: new Float64Array(columns * rows),
    along: new Float64Array(columns * rows)
  }
  const mark = (box: Rect, penalty: (length: number) => number) => {
    // Runs strictly inside the box on each axis, as `crossesBox` counts them.
    const row0 = firstAbove(grid.ys, box.y)
    const row1 = firstFrom(grid.ys, box.y + box.height)
    const column0 = firstAbove(grid.xs, box.x)
    const column1 = firstFrom(grid.xs, box.x + box.width)
    for (let j = row0; j < row1; j++) {
      for (let i = Math.max(0, column0 - 1); i < Math.min(columns - 1, column1); i++) {
        const key = i * rows + j
        penalties.across[key] = Math.max(
          penalties.across[key],
          penalty(grid.xs[i + 1] - grid.xs[i])
        )
      }
    }
    for (let i = column0; i < column1; i++) {
      for (let j = Math.max(0, row0 - 1); j < Math.min(rows - 1, row1); j++) {
        const key = i * rows + j
        penalties.along[key] = Math.max(penalties.along[key], penalty(grid.ys[j + 1] - grid.ys[j]))
      }
    }
  }
  for (const box of grid.near) mark(box, (length) => grid.nearCost * length)
  for (const box of grid.obstacles) mark(box, () => Infinity)
  return penalties
}

/** What the run from a grid point one step along `direction` costs besides its length. */
function stepPenalty(
  grid: Grid,
  penalties: Penalties,
  i: number,
  j: number,
  direction: number
): number {
  const rows = grid.ys.length
  const step = DIRECTIONS[direction]
  if (step.x > 0) return penalties.across[i * rows + j]
  if (step.x < 0) return penalties.across[(i - 1) * rows + j]
  if (step.y > 0) return penalties.along[i * rows + j]
  return penalties.along[i * rows + j - 1]
}

/** The states one run along a grid line away, that do not cross a box. */
function stepsFrom(grid: Grid, penalties: Penalties, state: GridState): GridState[] {
  const steps: GridState[] = []
  for (let direction = 0; direction < 4; direction++) {
    if (direction === (state.direction + 2) % 4) continue
    const step = DIRECTIONS[direction]
    const i = state.i + Math.sign(step.x)
    const j = state.j + Math.sign(step.y)
    if (i < 0 || j < 0 || i >= grid.xs.length || j >= grid.ys.length) continue
    const penalty = stepPenalty(grid, penalties, state.i, state.j, direction)
    if (penalty === Infinity) continue
    const p = { x: grid.xs[state.i], y: grid.ys[state.j] }
    const q = { x: grid.xs[i], y: grid.ys[j] }
    const length = Math.abs(q.x - p.x) + Math.abs(q.y - p.y)
    const onMidline = step.x === 0 ? q.x === grid.midX : q.y === grid.midY
    const turn = direction === state.direction ? 0 : grid.bendCost
    steps.push({
      cost: state.cost + length + penalty + turn + (onMidline ? 0 : OFF_MIDLINE_COST),
      tie: state.tie - (step.x === 0 ? q.x : q.y) * length,
      i,
      j,
      direction,
      previous: state
    })
  }
  return steps
}

/**
 * The fewest turns a walk heading `direction` must still take to arrive at `stub`, `dx` and `dy`
 * away, entering it head on: one to reach a point not straight ahead, and one to arrive heading
 * another way than it heads now.
 */
function turnsLeft(direction: number, dx: number, dy: number, stub: Stub): number {
  const arrival = SIDES.indexOf(opposite(stub.side))
  const step = DIRECTIONS[direction]
  const ahead =
    (dx === 0 && dy === 0) ||
    (dx === 0 && step.x === 0 && Math.sign(dy) === step.y) ||
    (dy === 0 && step.y === 0 && Math.sign(dx) === step.x)
  return Math.max(ahead ? 0 : 1, direction === arrival ? 0 : 1)
}

/**
 * The cheapest walk on the grid from a start stub to an end stub, entering it head on: of the
 * usual sides alone, or of every side the ends may take when going around other layers.
 */
function cheapestWalk(grid: Grid) {
  const index = (point: Vector) => ({ i: grid.xs.indexOf(point.x), j: grid.ys.indexOf(point.y) })
  const targets = new Map<number, Stub[]>()
  for (const stub of grid.ends) {
    const { i, j } = index(stub.point)
    const key = i * grid.ys.length + j
    targets.set(key, [...(targets.get(key) ?? []), stub])
  }
  const key = (state: GridState) => (state.i * grid.ys.length + state.j) * 4 + state.direction
  const best = new Map<number, GridState>()
  const penalties = stepPenalties(grid)
  // No walk on from a state costs less than the length left to an end stub, the turns it must
  // still take, and that stub.
  const remaining = (state: GridState) => {
    let least = Infinity
    for (const stub of grid.ends) {
      const dx = stub.point.x - grid.xs[state.i]
      const dy = stub.point.y - grid.ys[state.j]
      least = Math.min(
        least,
        Math.abs(dx) +
          Math.abs(dy) +
          turnsLeft(state.direction, dx, dy, stub) * grid.bendCost +
          stub.cost
      )
    }
    return least
  }
  const open = new MinHeap<GridState>(sooner)
  const offer = (state: GridState) => {
    const known = best.get(key(state))
    if (known && !cheaper(state, known)) return
    if (grid.guided) state.bound = state.cost + remaining(state)
    best.set(key(state), state)
    open.push(state)
  }
  for (const stub of grid.starts) {
    offer({
      cost: stub.cost,
      tie: 0,
      ...index(stub.point),
      direction: SIDES.indexOf(stub.side),
      previous: null,
      start: stub
    })
  }
  let done: GridState | null = null
  for (let state = open.pop(); state; state = open.pop()) {
    if (best.get(key(state)) !== state) continue
    if (done && (state.bound ?? state.cost) > done.cost + EPSILON) break
    for (const stub of targets.get(state.i * grid.ys.length + state.j) ?? []) {
      // Entering the end's stub from aside costs one more turn.
      const turn = state.direction === SIDES.indexOf(opposite(stub.side)) ? 0 : grid.bendCost
      const arrived = { ...state, cost: state.cost + turn + stub.cost, end: stub }
      if (!done || cheaper(arrived, done)) done = arrived
    }
    for (const next of stepsFrom(grid, penalties, state)) offer(next)
  }
  return done
}

/** Drops repeated points and points in the middle of a straight run. */
export function simplify(points: Vector[]): Vector[] {
  const result: Vector[] = []
  const same = (a: number, b: number) => Math.abs(a - b) < EPSILON
  for (const point of points) {
    const last = result.at(-1)
    if (last && same(last.x, point.x) && same(last.y, point.y)) continue
    const before = result.at(-2)
    if (
      before &&
      last &&
      ((same(before.x, last.x) && same(last.x, point.x)) ||
        (same(before.y, last.y) && same(last.y, point.y)))
    ) {
      result.pop()
    }
    result.push(point)
  }
  return result
}

/**
 * An elbow between two ends: the shortest route on the grid that avoids both layers, turns
 * penalised and placed midway between the layers where they can be, from the start's gap point to
 * the end's. Null when no route avoids the layers.
 */
export function elbowRoute(
  start: ConnectorRouteEnd,
  end: ConnectorRouteEnd,
  sides: [ConnectorSide, ConnectorSide],
  gaps: [number, number]
): ConnectorPiece[] | null {
  return elbowWalk(start, end, sides, gaps, NO_AVOIDANCE)?.pieces ?? null
}

/** An elbow's pieces and the sides it actually leaves and arrives by. */
export interface ElbowWalk {
  pieces: ConnectorPiece[]
  sides: [ConnectorSide, ConnectorSide]
}

/**
 * The cheapest elbow between two ends that keeps out of the ends' layers and `avoidance`'s
 * obstacles, by the usual sides or, at a cost, the other sides `avoidance` allows. Null when no
 * route keeps out of them.
 */
export function elbowWalk(
  start: ConnectorRouteEnd,
  end: ConnectorRouteEnd,
  sides: [ConnectorSide, ConnectorSide],
  gaps: [number, number],
  avoidance: ElbowAvoidance
): ElbowWalk | null {
  const grid = elbowGrid(start, end, sides, gaps, avoidance)
  if (grid.guided && grid.xs.length * grid.ys.length > MAX_AVOID_CELLS) return null
  const walk = cheapestWalk(grid)
  if (!walk?.end) return null
  const turns: Vector[] = []
  let first: GridState = walk
  for (let state: GridState | null = walk; state; state = state.previous) {
    turns.unshift({ x: grid.xs[state.i], y: grid.ys[state.j] })
    first = state
  }
  const startSide = first.start?.side ?? sides[0]
  const endSide = walk.end.side
  const from = along(attachment(start, startSide), OUTWARD[startSide], gaps[0])
  const to = along(attachment(end, endSide), OUTWARD[endSide], gaps[1])
  return {
    pieces: straightPieces(simplify([from, ...turns, to])),
    sides: [startSide, endSide]
  }
}
