import { cubicPoint } from '@open-pencil/scene-graph/geometry'
import type { PathSink } from '@open-pencil/scene-graph/paths'
import type { Vector } from '@open-pencil/scene-graph/primitives'

import { sideDashSpans } from '#core/canvas/strokes/sides'

import { round } from './paths'

/** One drawn piece of a path: a line, or a cubic with its two handles. */
interface Piece {
  from: Vector
  handles?: [Vector, Vector]
  to: Vector
  /** Distance along the piece at evenly spaced parameters, from 0 to its length. */
  lengths: number[]
}

interface Contour {
  pieces: Piece[]
  closed: boolean
}

/** Spans a cubic is measured in, each by Gauss–Legendre quadrature. */
const SAMPLES = 16
const EPSILON = 1e-6
/** Five-point Gauss–Legendre nodes on -1 to 1, with their weights. */
const GAUSS_LEGENDRE: ReadonlyArray<readonly [number, number]> = [
  [-0.906_179_845_938_664, 0.236_926_885_056_189_1],
  [-0.538_469_310_105_683_1, 0.478_628_670_499_366_5],
  [0, 0.568_888_888_888_888_9],
  [0.538_469_310_105_683_1, 0.478_628_670_499_366_5],
  [0.906_179_845_938_664, 0.236_926_885_056_189_1]
]

function pointAt(piece: Piece, t: number): Vector {
  const { from, handles, to } = piece
  if (handles) return cubicPoint(from, handles[0], handles[1], to, t)
  return { x: from.x + (to.x - from.x) * t, y: from.y + (to.y - from.y) * t }
}

/** The derivative at `t` of a cubic: 3((1-t)²(c1-from) + 2(1-t)t(c2-c1) + t²(to-c2)). */
function tangentAt({ from, handles, to }: Piece, t: number): Vector {
  if (!handles) return { x: to.x - from.x, y: to.y - from.y }
  const [c1, c2] = handles
  const u = 1 - t
  const [a, b, c] = [3 * u * u, 6 * u * t, 3 * t * t]
  return {
    x: a * (c1.x - from.x) + b * (c2.x - c1.x) + c * (to.x - c2.x),
    y: a * (c1.y - from.y) + b * (c2.y - c1.y) + c * (to.y - c2.y)
  }
}

/** The length of `piece` from parameter `t0` to `t1`. */
function arcLength(piece: Piece, t0: number, t1: number): number {
  const [half, middle] = [(t1 - t0) / 2, (t0 + t1) / 2]
  let sum = 0
  for (const [node, weight] of GAUSS_LEGENDRE) {
    const d = tangentAt(piece, middle + half * node)
    sum += weight * Math.hypot(d.x, d.y)
  }
  return sum * half
}

function measured(from: Vector, to: Vector, handles?: [Vector, Vector]): Piece {
  if (!handles) return { from, to, lengths: [0, Math.hypot(to.x - from.x, to.y - from.y)] }
  const piece: Piece = { from, handles, to, lengths: [0] }
  for (let step = 1; step <= SAMPLES; step++) {
    const span = arcLength(piece, (step - 1) / SAMPLES, step / SAMPLES)
    piece.lengths.push(piece.lengths[step - 1] + span)
  }
  return piece
}

const lengthOf = (piece: Piece) => piece.lengths[piece.lengths.length - 1]

/**
 * The parameter at `distance` along `piece`: found in its measured spans, then narrowed by Newton's
 * method, falling back to halving where the curve slows to a stop, to well under a hundredth of
 * a pixel.
 */
function parameterAt(piece: Piece, distance: number): number {
  const total = lengthOf(piece)
  if (!piece.handles) return total > 0 ? Math.min(1, Math.max(0, distance / total)) : 0
  const { lengths } = piece
  const steps = lengths.length - 1
  const step = lengths.findIndex((length, index) => index > 0 && length >= distance)
  if (step === -1) return 1
  const base = (step - 1) / steps
  const target = distance - lengths[step - 1]
  let [low, high] = [base, step / steps]
  let t = (low + high) / 2
  for (let iteration = 0; iteration < 32; iteration++) {
    const error = arcLength(piece, base, t) - target
    if (Math.abs(error) < 1e-9 * Math.max(1, total)) break
    if (error > 0) high = t
    else low = t
    const d = tangentAt(piece, t)
    const next = t - error / Math.hypot(d.x, d.y)
    t = next > low && next < high ? next : (low + high) / 2
  }
  return t
}

/** The part of `piece` from `start` to `end` along it, written into `parts` after a point. */
function writeSpan(parts: string[], piece: Piece, start: number, end: number): void {
  const [t0, t1] = [parameterAt(piece, start), parameterAt(piece, end)]
  const to = pointAt(piece, t1)
  if (!piece.handles) {
    parts.push(`L${round(to.x)} ${round(to.y)}`)
    return
  }
  // The cubic between t0 and t1: its handles a third of the span along the tangents at either end.
  const from = pointAt(piece, t0)
  const scale = (t1 - t0) / 3
  const [d0, d1] = [tangentAt(piece, t0), tangentAt(piece, t1)]
  parts.push(
    `C${round(from.x + d0.x * scale)} ${round(from.y + d0.y * scale)} ` +
      `${round(to.x - d1.x * scale)} ${round(to.y - d1.y * scale)} ${round(to.x)} ${round(to.y)}`
  )
}

/** A sink that keeps each contour's pieces, measured, to dash them after. */
function recordingSink(contours: Contour[]): PathSink {
  let start: Vector = { x: 0, y: 0 }
  let point: Vector = { x: 0, y: 0 }
  const current = () => contours.at(-1)
  return {
    moveTo: (x, y) => {
      start = point = { x, y }
      contours.push({ pieces: [], closed: false })
    },
    lineTo: (x, y) => {
      current()?.pieces.push(measured(point, { x, y }))
      point = { x, y }
    },
    cubicTo: (x1, y1, x2, y2, x, y) => {
      current()?.pieces.push(
        measured(point, { x, y }, [
          { x: x1, y: y1 },
          { x: x2, y: y2 }
        ])
      )
      point = { x, y }
    },
    close: () => {
      const contour = current()
      if (!contour) return
      if (Math.hypot(start.x - point.x, start.y - point.y) > EPSILON)
        contour.pieces.push(measured(point, start))
      contour.closed = true
      point = start
    }
  }
}

/** A dash: spans of consecutive pieces, as [piece, start, end]. */
type Dash = Array<[number, number, number]>

/**
 * The dashes of one contour, `pattern` fitted to each piece with half a dash at either end, and
 * dashes that meet where one piece gives way to the next run on through it as one.
 */
function contourDashes({ pieces, closed }: Contour, pattern: readonly number[]): Dash[] {
  const dashes: Dash[] = []
  pieces.forEach((piece, index) => {
    for (const [start, end] of sideDashSpans(lengthOf(piece), pattern)) {
      const last = dashes.at(-1)?.at(-1)
      const continues = last?.[0] === index - 1 && lengthOf(pieces[last[0]]) - last[2] < EPSILON
      if (continues && start < EPSILON) dashes[dashes.length - 1].push([index, start, end])
      else dashes.push([[index, start, end]])
    }
  })
  // A closed contour's last dash runs on into its first.
  const [first, last] = [dashes.at(0), dashes.at(-1)]
  if (closed && first && last && first !== last) {
    const [end] = last.slice(-1)
    const [begin] = first
    if (
      lengthOf(pieces[end[0]]) - end[2] < EPSILON &&
      end[0] === pieces.length - 1 &&
      begin[0] === 0 &&
      begin[1] < EPSILON
    ) {
      dashes[0] = [...last, ...first]
      dashes.pop()
    }
  }
  return dashes
}

/** Whether `dash` runs all the way round a closed contour, from its start back to it. */
function coversLoop({ pieces, closed }: Contour, dash: Dash): boolean {
  const [begin, end] = [dash[0], dash[dash.length - 1]]
  return (
    closed &&
    begin[0] === 0 &&
    begin[1] < EPSILON &&
    end[0] === pieces.length - 1 &&
    lengthOf(pieces[end[0]]) - end[2] < EPSILON
  )
}

/**
 * Path data for the dashes of the path `write` draws, as Figma writes a dashed stroke in SVG: each
 * dash its own subpath, `pattern` fitted to each segment, a rounded corner being one, with half a
 * dash at either end, and dashes meeting at a corner joined there.
 */
export function fittedDashData(
  write: (sink: PathSink) => void,
  pattern: readonly number[]
): string {
  const contours: Contour[] = []
  write(recordingSink(contours))
  const parts: string[] = []
  for (const contour of contours) {
    const dashes = contourDashes(contour, pattern)
    for (const dash of dashes) {
      const [[index, start]] = dash
      const from = pointAt(contour.pieces[index], parameterAt(contour.pieces[index], start))
      parts.push(`M${round(from.x)} ${round(from.y)}`)
      for (const [piece, s, e] of dash) writeSpan(parts, contour.pieces[piece], s, e)
    }
    // One dash all the way round a loop joins where it meets itself, as the loop undashed does.
    if (dashes.length === 1 && coversLoop(contour, dashes[0])) parts.push('Z')
  }
  return parts.join('')
}
