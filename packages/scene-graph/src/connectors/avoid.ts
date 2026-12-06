import { uniq } from 'es-toolkit'

import type { Rect } from '../primitives'
import { crossesBox, elbowWalk, type ElbowAvoidance, type ElbowWalk } from './elbow'
import type { ConnectorPiece } from './pieces'
import { SIDES, sidesFor, type ConnectorRouteEnd, type ConnectorSide } from './sides'

/** How far a route that goes around a layer runs from it, where there is room. */
export const AVOID_CLEARANCE = 20
/** How close a route that goes around a layer may come to it, through a narrow gap. */
const AVOID_MARGIN = 8
/** What a turn costs on a route around other layers, so it goes round in as few turns as it can. */
const AVOID_BEND_COST = 60
/** What running within the clearance of a layer costs per unit, on top of the length. */
const AVOID_NEAR_COST = 1
/** How far into a layer a route must reach to count as crossing it: running along its edge does. */
const CROSSING_REACH = 1

function grow(box: Rect, by: number): Rect {
  return { x: box.x - by, y: box.y - by, width: box.width + 2 * by, height: box.height + 2 * by }
}

function overlaps(a: Rect, b: Rect): boolean {
  return a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height
}

function union(a: Rect, b: Rect): Rect {
  const x = Math.min(a.x, b.x)
  const y = Math.min(a.y, b.y)
  return {
    x,
    y,
    width: Math.max(a.x + a.width, b.x + b.width) - x,
    height: Math.max(a.y + a.height, b.y + b.height) - y
  }
}

function endBox(end: ConnectorRouteEnd): Rect {
  return end.box ?? { x: end.point.x, y: end.point.y, width: 0, height: 0 }
}

/** The obstacles any piece of a straight-run route passes through. */
export function obstaclesCrossed(pieces: ConnectorPiece[], obstacles: Rect[]): Rect[] {
  return obstacles.filter((box) => {
    const reach = grow(box, CROSSING_REACH)
    return pieces.some((piece) => crossesBox(piece.from, piece.to, reach))
  })
}

/**
 * The obstacles a route around `crossed` has to reckon with: those in the area the ends and the
 * crossed layers cover, and, in turn, those near the ones already taken, so a row of layers is
 * gone round as a whole.
 */
function obstaclesAround(
  start: ConnectorRouteEnd,
  end: ConnectorRouteEnd,
  crossed: Rect[],
  obstacles: Rect[]
): Rect[] {
  let area = [...crossed].reduce(union, union(endBox(start), endBox(end)))
  const taken = new Set(crossed)
  for (let grew = true; grew;) {
    grew = false
    const reach = grow(area, AVOID_CLEARANCE * 2)
    for (const box of obstacles) {
      if (taken.has(box) || !overlaps(box, reach)) continue
      taken.add(box)
      area = union(area, box)
      grew = true
    }
  }
  return [...taken]
}

/**
 * Lines along one axis a route around layers may run on: a clearance outside each layer, and
 * midway between neighbouring edges, through the gaps between layers.
 */
function aroundLines(spans: [number, number][]): number[] {
  const lines: number[] = []
  for (const [from, to] of spans) lines.push(from - AVOID_CLEARANCE, to + AVOID_CLEARANCE)
  const edges = uniq(spans.flat()).sort((a, b) => a - b)
  for (let n = 1; n < edges.length; n++) {
    if (edges[n] - edges[n - 1] > 2 * AVOID_MARGIN) lines.push((edges[n - 1] + edges[n]) / 2)
  }
  return lines
}

/** The sides an end may leave or arrive by on a route around layers. */
function sidesOf(end: ConnectorRouteEnd): readonly ConnectorSide[] {
  return end.box ? sidesFor(end.magnet) : SIDES
}

/**
 * An elbow that goes around `obstacles`, other layers its usual route passes through: by any
 * sides the ends' magnets allow, the shortest route in the fewest turns that keeps a margin from
 * every obstacle, through the gaps between them or round them. The usual sides win a tie. Null
 * when the usual route crosses none of them, or no route avoids them.
 */
export function avoidingElbowRoute(
  start: ConnectorRouteEnd,
  end: ConnectorRouteEnd,
  sides: [ConnectorSide, ConnectorSide],
  gaps: [number, number],
  usual: ConnectorPiece[],
  obstacles: Rect[]
): ElbowWalk | null {
  const crossed = obstaclesCrossed(usual, obstacles)
  if (crossed.length === 0) return null
  const around = obstaclesAround(start, end, crossed, obstacles)
  const boxes = [...around, ...[start.box, end.box].filter((box) => box !== null)]
  const avoidance: ElbowAvoidance = {
    obstacles: obstacles.map((box) => grow(box, AVOID_MARGIN)),
    // Strictly inside the clearance, so a route on a clearance line pays nothing.
    near: obstacles.map((box) => grow(box, AVOID_CLEARANCE - CROSSING_REACH)),
    nearCost: AVOID_NEAR_COST,
    xs: aroundLines(boxes.map((box) => [box.x, box.x + box.width])),
    ys: aroundLines(boxes.map((box) => [box.y, box.y + box.height])),
    bendCost: AVOID_BEND_COST,
    sides: [sidesOf(start), sidesOf(end)]
  }
  return elbowWalk(start, end, sides, gaps, avoidance)
}
