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

/** Samples a cubic is measured at, enough that a dash ends within a hundredth of a pixel. */
const SAMPLES = 64
const EPSILON = 1e-6

function cubicAt(from: Vector, [c1, c2]: [Vector, Vector], to: Vector, t: number): Vector {
  const u = 1 - t
  const [a, b, c, d] = [u * u * u, 3 * u * u * t, 3 * u * t * t, t * t * t]
  return {
    x: a * from.x + b * c1.x + c * c2.x + d * to.x,
    y: a * from.y + b * c1.y + c * c2.y + d * to.y
  }
}

function pointAt(piece: Piece, t: number): Vector {
  const { from, handles, to } = piece
  if (handles) return cubicAt(from, handles, to, t)
  return { x: from.x + (to.x - from.x) * t, y: from.y + (to.y - from.y) * t }
}

function measured(from: Vector, to: Vector, handles?: [Vector, Vector]): Piece {
  if (!handles) return { from, to, lengths: [0, Math.hypot(to.x - from.x, to.y - from.y)] }
  const lengths = [0]
  let last = from
  for (let step = 1; step <= SAMPLES; step++) {
    const point = cubicAt(from, handles, to, step / SAMPLES)
    lengths.push(lengths[step - 1] + Math.hypot(point.x - last.x, point.y - last.y))
    last = point
  }
  return { from, handles, to, lengths }
}

const lengthOf = (piece: Piece) => piece.lengths[piece.lengths.length - 1]

/** The parameter at `distance` along `piece`. */
function parameterAt(piece: Piece, distance: number): number {
  const { lengths } = piece
  const steps = lengths.length - 1
  for (let step = 1; step <= steps; step++) {
    if (lengths[step] < distance) continue
    const span = lengths[step] - lengths[step - 1]
    const within = span > 0 ? (distance - lengths[step - 1]) / span : 0
    return (step - 1 + within) / steps
  }
  return 1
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
  const [c1, c2] = piece.handles
  const from = pointAt(piece, t0)
  // The derivative at t: 3((1-t)²(c1-from) + 2(1-t)t(c2-c1) + t²(to-c2)).
  const tangent = (t: number): Vector => {
    const u = 1 - t
    const [a, b, c] = [3 * u * u, 6 * u * t, 3 * t * t]
    return {
      x: a * (c1.x - piece.from.x) + b * (c2.x - c1.x) + c * (piece.to.x - c2.x),
      y: a * (c1.y - piece.from.y) + b * (c2.y - c1.y) + c * (piece.to.y - c2.y)
    }
  }
  const scale = (t1 - t0) / 3
  const [d0, d1] = [tangent(t0), tangent(t1)]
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
    for (const dash of contourDashes(contour, pattern)) {
      const [[index, start]] = dash
      const from = pointAt(contour.pieces[index], parameterAt(contour.pieces[index], start))
      parts.push(`M${round(from.x)} ${round(from.y)}`)
      for (const [piece, s, e] of dash) writeSpan(parts, contour.pieces[piece], s, e)
    }
  }
  return parts.join('')
}
