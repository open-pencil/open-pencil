import { cubicPoint } from './cubic'
import { sideLeavingDirection } from './paths/loop'
import { segmentsByVertex } from './paths/network'
import type { Vector } from './primitives'
import type { Stroke, StrokeCap, VectorNetwork, VectorSegment, VectorVertex } from './types'

export type ArrowCapKind =
  | 'ARROW_LINES'
  | 'ARROW_EQUILATERAL'
  | 'TRIANGLE_FILLED'
  | 'DIAMOND_FILLED'
  | 'CIRCLE_FILLED'

export interface ArrowEndpoint {
  x: number
  y: number
  /** Direction the arrow points, in radians, away from the path. */
  angle: number
  cap: ArrowCapKind
}

export interface ArrowWing {
  from: Vector
  to: Vector
}

/**
 * Arrow heads relative to stroke weight, from the stroke outlines Figma gives for them. The
 * triangle heads run 5 back from the end and spread to 5/√3 on either side: the equilateral
 * arrow comes to its point at the end, and the filled triangle has its base across it. The
 * diamond reaches 5/√3 from the end every way, and the circle has radius 8/3. A line arrow's
 * wings meet at the end and run 4.5 back at 45°, stroked at the line's weight with round ends.
 */
const TRIANGLE_HEAD_DEPTH = 5
const TRIANGLE_HEAD_HALF_WIDTH = 5 / Math.sqrt(3)
const CIRCLE_HEAD_RADIUS = 8 / 3
const WING_LENGTH = 4.5
const WING_SWEEP = Math.PI / 4
/** How far a line stops short of its end under a triangle head: half a weight inside its base. */
const SHAFT_TRIM = TRIANGLE_HEAD_DEPTH - 0.5
/**
 * The furthest any head reaches past its line's box. On a line shorter than its head, a triangle
 * reaches back from the end to its base corners, and a line arrow's wings their full length.
 */
const HEAD_REACH = Math.max(
  WING_LENGTH + 0.5,
  Math.hypot(TRIANGLE_HEAD_DEPTH, TRIANGLE_HEAD_HALF_WIDTH),
  CIRCLE_HEAD_RADIUS
)

const ARROW_CAPS: ReadonlySet<string> = new Set<ArrowCapKind>([
  'ARROW_LINES',
  'ARROW_EQUILATERAL',
  'TRIANGLE_FILLED',
  'DIAMOND_FILLED',
  'CIRCLE_FILLED'
])

export function isArrowCap(cap: string | undefined): cap is ArrowCapKind {
  return cap !== undefined && ARROW_CAPS.has(cap)
}

/**
 * Worst-case reach of an arrow head past the path. Used to widen visual bounds and render
 * margins so heads are not cropped by caches, exports, or culling. Vertex-level caps in the
 * network count even when no stroke or node cap is an arrow.
 */
export function arrowCapOverflow(
  strokes?: Stroke[],
  fallbackCap?: StrokeCap,
  network?: VectorNetwork | null
): number {
  const networkHasArrow = network?.vertices.some((vertex) => isArrowCap(vertex.strokeCap)) ?? false
  let overflow = 0
  for (const stroke of strokes ?? []) {
    if (!stroke.visible) continue
    if (networkHasArrow || isArrowCap(stroke.cap ?? fallbackCap)) {
      overflow = Math.max(overflow, HEAD_REACH * stroke.weight)
    }
  }
  return overflow
}

/** The cap a vertex draws with: its own, or the stroke's. */
export function vertexCap(vertex: VectorVertex, fallbackCap: StrokeCap): StrokeCap {
  return (vertex.strokeCap as StrokeCap | undefined) ?? fallbackCap
}

/** An open path end: its segment and which end of it, and its cap. */
export interface OpenPathEnd {
  segment: number
  side: 'start' | 'end'
  cap: StrokeCap
}

/** The open ends of `network`: vertices used by exactly one segment. */
export function openPathEnds(network: VectorNetwork, fallbackCap: StrokeCap): OpenPathEnd[] {
  const degrees = Array.from({ length: network.vertices.length }, () => 0)
  for (const segment of network.segments) {
    degrees[segment.start]++
    degrees[segment.end]++
  }
  const ends: OpenPathEnd[] = []
  network.segments.forEach((segment, index) => {
    for (const side of ['start', 'end'] as const) {
      const vertex = network.vertices[segment[side]]
      if (degrees[segment[side]] !== 1) continue
      ends.push({ segment: index, side, cap: vertexCap(vertex, fallbackCap) })
    }
  })
  return ends
}

const HANDLE_NOISE = 0.001

function collapsedIfNoise(handle: Vector): Vector {
  const isNoise = Math.abs(handle.x) <= HANDLE_NOISE && Math.abs(handle.y) <= HANDLE_NOISE
  return isNoise ? { x: 0, y: 0 } : handle
}

function withoutHandleNoise(segment: VectorSegment): VectorSegment {
  return {
    ...segment,
    tangentStart: collapsedIfNoise(segment.tangentStart),
    tangentEnd: collapsedIfNoise(segment.tangentEnd)
  }
}

/** The outward angle at a segment end, or null if a head there would have no direction. */
export function arrowEndpointAngle(
  network: VectorNetwork,
  index: number,
  side: 'start' | 'end'
): number | null {
  const segment = withoutHandleNoise(network.segments[index])
  const intoPath = sideLeavingDirection(
    { vertices: network.vertices, segments: [segment] },
    0,
    side
  )
  if (intoPath.x === 0 && intoPath.y === 0) return null
  return Math.atan2(-intoPath.y, -intoPath.x)
}

/**
 * Finds the open path ends that should carry an arrow head: vertices used by
 * exactly one segment, with a per-vertex cap override falling back to the
 * stroke cap. The returned angle points away from the path, following the
 * terminal bezier tangent when the segment is curved.
 */
export function collectArrowEndpoints(
  network: VectorNetwork,
  fallbackCap: StrokeCap
): ArrowEndpoint[] {
  const endpoints: ArrowEndpoint[] = []
  for (const { segment: index, side, cap } of openPathEnds(network, fallbackCap)) {
    if (!isArrowCap(cap)) continue
    const angle = arrowEndpointAngle(network, index, side)
    if (angle === null) continue
    const { x, y } = network.vertices[network.segments[index][side]]
    endpoints.push({ x, y, angle, cap })
  }
  return endpoints
}

/** A round or square cap on one end of a path, drawn past the end its line stops flat at. */
export interface PlainEndCap {
  x: number
  y: number
  /** Direction the cap reaches in, in radians, away from the path. */
  angle: number
  cap: 'ROUND' | 'SQUARE'
}

function isPlainCap(cap: StrokeCap): cap is PlainEndCap['cap'] {
  return cap === 'ROUND' || cap === 'SQUARE'
}

type PathEnd = Pick<OpenPathEnd, 'segment' | 'side'>

/** The end the path goes on from past `end`'s segment, or null where it stops or branches. */
function onwardEnd(
  { segments }: VectorNetwork,
  byVertex: ReadonlyMap<number, readonly number[]>,
  { segment, side }: PathEnd
): PathEnd | null {
  const far = segments[segment][side === 'start' ? 'end' : 'start']
  const onward = (byVertex.get(far) ?? []).filter((index) => index !== segment)
  if (onward.length !== 1) return null
  const [next] = onward
  const { start, end } = segments[next]
  if (start === end) return null
  return { segment: next, side: start === far ? 'start' : 'end' }
}

/**
 * The outward angle at an open end, looking past segments collapsed to a point there, as a
 * stroke's own caps do. Null when the path branches first or is all one point.
 */
function outwardAngle(network: VectorNetwork, end: PathEnd): number | null {
  const own = arrowEndpointAngle(network, end.segment, end.side)
  if (own !== null) return own
  const byVertex = segmentsByVertex(network.segments)
  let at = onwardEnd(network, byVertex, end)
  while (at) {
    const angle = arrowEndpointAngle(network, at.segment, at.side)
    if (angle !== null) return angle
    at = onwardEnd(network, byVertex, at)
  }
  return null
}

/**
 * The round and square caps to draw at `network`'s open ends one by one, over a line stroked
 * flat, or null when one stroke draws them all: no end has a cap of its own, or every end without
 * a head takes the stroke's and there are no dashes. Under caps of their own, dashes stay flat, as
 * in Figma.
 */
export function ownEndCaps(
  network: VectorNetwork,
  fallbackCap: StrokeCap,
  dashed: boolean
): PlainEndCap[] | null {
  // Without caps of their own, every end takes the stroke's, which the stroke draws itself: on a
  // dashed path that rounds or squares every dash, as Figma does.
  if (!network.vertices.some((vertex) => vertex.strokeCap !== undefined)) return null
  const open = openPathEnds(network, fallbackCap)
  if (open.length === 0) return null
  const ends = open.filter(({ cap }) => !isArrowCap(cap))
  const shared = isArrowCap(fallbackCap) ? 'NONE' : fallbackCap
  if (!dashed && ends.every(({ cap }) => cap === shared)) return null
  const caps: PlainEndCap[] = []
  for (const end of ends) {
    if (!isPlainCap(end.cap)) continue
    const angle = outwardAngle(network, end)
    if (angle === null) continue
    const { x, y } = network.vertices[network.segments[end.segment][end.side]]
    caps.push({ x, y, angle, cap: end.cap })
  }
  return caps
}

/**
 * How far the corners of a network's square caps reach past its box along either axis: half a
 * weight on a level or upright end, up to √2 times that on a diagonal one.
 */
export function squareCapOverflow(
  strokes?: Stroke[],
  fallbackCap?: StrokeCap,
  network?: VectorNetwork | null
): number {
  if (!network) return 0
  const drawn = (strokes ?? []).filter((stroke) => stroke.visible)
  const squared = (stroke: Stroke) => (stroke.cap ?? fallbackCap) === 'SQUARE'
  const networkHasSquare = network.vertices.some((vertex) => vertex.strokeCap === 'SQUARE')
  if (!networkHasSquare && !drawn.some(squared)) return 0
  // The furthest reach of the ends squared by their own cap, and of the ends taking the stroke's.
  let own = 0
  let inherited = 0
  for (const end of openPathEnds(network, 'NONE')) {
    const vertexCap = network.vertices[network.segments[end.segment][end.side]].strokeCap
    if (vertexCap !== undefined && vertexCap !== 'SQUARE') continue
    const angle = outwardAngle(network, end)
    if (angle === null) continue
    const reach = Math.abs(Math.cos(angle)) + Math.abs(Math.sin(angle))
    if (vertexCap === 'SQUARE') own = Math.max(own, reach)
    else inherited = Math.max(inherited, reach)
  }
  let overflow = 0
  for (const stroke of drawn) {
    const reach = squared(stroke) ? Math.max(own, inherited) : own
    overflow = Math.max(overflow, (reach * stroke.weight) / 2)
  }
  return overflow
}

/** Corners of a square cap, half a weight past the end, in drawing order. */
export function squareCapPoints(
  x: number,
  y: number,
  angle: number,
  weight: number
): [Vector, Vector, Vector, Vector] {
  const { dir, perp } = headAxes(angle)
  const half = weight / 2
  const at = (out: number, side: number) => ({
    x: x + out * dir.x + side * perp.x,
    y: y + out * dir.y + side * perp.y
  })
  return [at(0, -half), at(half, -half), at(half, half), at(0, half)]
}

/**
 * Points of a filled equilateral arrow head: tip first, then the two base corners. The tip sits
 * exactly on the endpoint and the head sweeps back along the path.
 */
export function equilateralArrowPoints(
  x: number,
  y: number,
  angle: number,
  weight: number
): [Vector, Vector, Vector] {
  const { dir, perp } = headAxes(angle)
  const half = TRIANGLE_HEAD_HALF_WIDTH * weight
  const baseX = x - TRIANGLE_HEAD_DEPTH * weight * dir.x
  const baseY = y - TRIANGLE_HEAD_DEPTH * weight * dir.y
  return [
    { x, y },
    { x: baseX - half * perp.x, y: baseY - half * perp.y },
    { x: baseX + half * perp.x, y: baseY + half * perp.y }
  ]
}

/** The two wings of an open (lines-style) arrow head, each from the tip to its end. */
export function arrowLinesSegments(
  x: number,
  y: number,
  angle: number,
  weight: number
): [ArrowWing, ArrowWing] {
  const wingLength = WING_LENGTH * weight
  const tip = { x, y }
  const makeWing = (wingAngle: number): ArrowWing => ({
    from: tip,
    to: { x: x + wingLength * Math.cos(wingAngle), y: y + wingLength * Math.sin(wingAngle) }
  })
  return [makeWing(angle + Math.PI - WING_SWEEP), makeWing(angle + Math.PI + WING_SWEEP)]
}

function headAxes(angle: number) {
  const dir = { x: Math.cos(angle), y: Math.sin(angle) }
  return { dir, perp: { x: -dir.y, y: dir.x } }
}

/**
 * Points of a filled triangle head: its base across the end, narrowing back along the path to
 * the shaft's width, in drawing order.
 */
export function triangleCapPoints(
  x: number,
  y: number,
  angle: number,
  weight: number
): [Vector, Vector, Vector, Vector] {
  const { dir, perp } = headAxes(angle)
  const back = {
    x: x - TRIANGLE_HEAD_DEPTH * weight * dir.x,
    y: y - TRIANGLE_HEAD_DEPTH * weight * dir.y
  }
  const at = (point: Vector, side: number) => ({
    x: point.x + side * perp.x,
    y: point.y + side * perp.y
  })
  const half = TRIANGLE_HEAD_HALF_WIDTH * weight
  return [at(back, weight / 2), at({ x, y }, half), at({ x, y }, -half), at(back, -weight / 2)]
}

/** Points of a filled diamond head centred on the end, in drawing order. */
export function diamondCapPoints(
  x: number,
  y: number,
  angle: number,
  weight: number
): [Vector, Vector, Vector, Vector] {
  const { dir, perp } = headAxes(angle)
  const reach = TRIANGLE_HEAD_HALF_WIDTH * weight
  return [
    { x: x + reach * dir.x, y: y + reach * dir.y },
    { x: x + reach * perp.x, y: y + reach * perp.y },
    { x: x - reach * dir.x, y: y - reach * dir.y },
    { x: x - reach * perp.x, y: y - reach * perp.y }
  ]
}

/** Radius of a filled circle head, centred on the end. */
export function circleCapRadius(weight: number): number {
  return CIRCLE_HEAD_RADIUS * weight
}

function trimsShaft(cap: StrokeCap | undefined): boolean {
  return cap === 'TRIANGLE_FILLED' || cap === 'ARROW_EQUILATERAL'
}

/** Whether any open end of `network` carries a head the line stops short of. */
export function hasTrimmedShaft(network: VectorNetwork, fallbackCap: StrokeCap): boolean {
  return network.vertices.some((vertex) => trimsShaft(vertexCap(vertex, fallbackCap)))
}

/**
 * The network with its line pulled back from each open end that carries a triangle or
 * equilateral head, as Figma draws it, so the line's own cap stays inside the head.
 */
export function trimArrowShafts(
  network: VectorNetwork,
  fallbackCap: StrokeCap,
  weight: number
): VectorNetwork {
  const trimmed = structuredClone(network)
  // By segment and side, not position: an open path's two ends may meet at one point.
  for (const { segment, side, cap } of openPathEnds(network, fallbackCap)) {
    if (!trimsShaft(cap)) continue
    trimSegmentEnd(trimmed, trimmed.segments[segment], side === 'end', SHAFT_TRIM * weight)
  }
  return trimmed
}

type Cubic = [Vector, Vector, Vector, Vector]

function cubicAt([a, b, c, d]: Cubic, t: number): Vector {
  return cubicPoint(a, b, c, d, t)
}

function lerp(a: Vector, b: Vector, t: number): Vector {
  return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t }
}

/** The part of a cubic from its start to `t`, by de Casteljau. */
function cubicHead([a, b, c, d]: Cubic, t: number): Cubic {
  const ab = lerp(a, b, t)
  const bc = lerp(b, c, t)
  const cd = lerp(c, d, t)
  const abc = lerp(ab, bc, t)
  const bcd = lerp(bc, cd, t)
  return [a, ab, abc, lerp(abc, bcd, t)]
}

/**
 * Pulls one end of `segment` back along it until it lies `distance` from where it was, keeping
 * the rest of the curve where it is.
 */
function trimSegmentEnd(
  network: VectorNetwork,
  segment: VectorNetwork['segments'][number],
  atEnd: boolean,
  distance: number
) {
  const start = network.vertices[segment.start]
  const end = network.vertices[segment.end]
  // Oriented so the trimmed end comes last.
  const from = atEnd ? start : end
  const to = atEnd ? end : start
  const out = atEnd ? segment.tangentStart : segment.tangentEnd
  const back = atEnd ? segment.tangentEnd : segment.tangentStart
  const cubic: Cubic = [
    { x: from.x, y: from.y },
    { x: from.x + out.x, y: from.y + out.y },
    { x: to.x + back.x, y: to.y + back.y },
    { x: to.x, y: to.y }
  ]
  const length = Math.hypot(to.x - from.x, to.y - from.y)
  if (length <= distance) return
  const index = atEnd ? segment.end : segment.start
  const isStraight = out.x === 0 && out.y === 0 && back.x === 0 && back.y === 0
  if (isStraight) {
    // A straight segment stays straight, so the corner before it keeps its radius.
    const keep = (length - distance) / length
    const vertex = network.vertices[index]
    network.vertices[index] = {
      ...vertex,
      x: from.x + (to.x - from.x) * keep,
      y: from.y + (to.y - from.y) * keep
    }
    return
  }
  let low = 0
  let high = 1
  for (let step = 0; step < 40; step++) {
    const t = (low + high) / 2
    const point = cubicAt(cubic, t)
    if (Math.hypot(point.x - to.x, point.y - to.y) > distance) low = t
    else high = t
  }
  const [, c1, c2, tip] = cubicHead(cubic, low)
  network.vertices[index] = { ...network.vertices[index], x: tip.x, y: tip.y }
  const kept = { x: c1.x - from.x, y: c1.y - from.y }
  const trimmedBack = { x: c2.x - tip.x, y: c2.y - tip.y }
  if (atEnd) {
    segment.tangentStart = kept
    segment.tangentEnd = trimmedBack
  } else {
    segment.tangentEnd = kept
    segment.tangentStart = trimmedBack
  }
}

/**
 * Where Figma strokes a LINE running from its origin to (`width`, `height`): a full weight to one
 * side, toward its local negative y, whatever the stroke's alignment. Under a cap both ends come in
 * by half a weight, so the cap or head ends where the line does; an equilateral arrow already
 * comes to its point at the end, so it stays there.
 */
export function lineStrokeEnds(
  width: number,
  height: number,
  weight: number,
  cap: StrokeCap | undefined,
  // Flatten insets a full half weight even past the middle, reversing a short line (live-measured).
  insetPastMiddle = false
): { start: Vector; end: Vector } {
  const length = Math.hypot(width, height)
  if (length === 0) return { start: { x: 0, y: 0 }, end: { x: 0, y: 0 } }
  const ux = width / length
  const uy = height / length
  const inset =
    cap === undefined || cap === 'NONE' || cap === 'ARROW_EQUILATERAL'
      ? 0
      : (insetPastMiddle ? weight : Math.min(weight, length)) / 2
  const offset = { x: (uy * weight) / 2, y: (-ux * weight) / 2 }
  return {
    start: { x: ux * inset + offset.x, y: uy * inset + offset.y },
    end: { x: width - ux * inset + offset.x, y: height - uy * inset + offset.y }
  }
}
