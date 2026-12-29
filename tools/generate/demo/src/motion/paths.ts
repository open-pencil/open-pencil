import { svgPathSink, type PathSink } from '@open-pencil/scene-graph/paths'

/** A point in a layer's box. */
export type Point = readonly [x: number, y: number]

/** The handle length that makes four cubic curves a circle, as a share of its radius. */
const CIRCLE_HANDLE = 0.5523

/** What `draw` writes, as SVG path data. */
function pathData(draw: (sink: PathSink) => void): string {
  const parts: string[] = []
  draw(svgPathSink(parts))
  return parts.join('')
}

/** Straight lines through `points`, `sink` at the first. */
function trace(sink: PathSink, points: readonly Point[]) {
  points.forEach(([x, y], index) => (index === 0 ? sink.moveTo(x, y) : sink.lineTo(x, y)))
}

/**
 * A smooth curve through `points`, written as cubic curves whose handles follow the points on
 * either side (Catmull-Rom); `closed` joins the last point back to the first as smoothly.
 */
function traceSmooth(sink: PathSink, points: readonly Point[], closed: boolean) {
  const count = points.length
  const at = (index: number): Point =>
    closed ? points[(index + count) % count] : points[Math.min(Math.max(index, 0), count - 1)]
  sink.moveTo(...at(0))
  for (let index = 0; index < (closed ? count : count - 1); index++) {
    const [x0, y0] = at(index - 1)
    const [x1, y1] = at(index)
    const [x2, y2] = at(index + 1)
    const [x3, y3] = at(index + 2)
    sink.cubicTo(
      x1 + (x2 - x0) / 6,
      y1 + (y2 - y0) / 6,
      x2 - (x3 - x1) / 6,
      y2 - (y3 - y1) / 6,
      x2,
      y2
    )
  }
  if (closed) sink.close()
}

/** An open line through `points`, straight between them. */
export const polyline = (points: readonly Point[]) => pathData((sink) => trace(sink, points))

/** Closed shapes, each through its points, as one path. */
export const polygons = (shapes: readonly (readonly Point[])[]) =>
  pathData((sink) => {
    for (const shape of shapes) {
      trace(sink, shape)
      sink.close()
    }
  })

/** Separate straight strokes, each from one point to another, as one path. */
export const segments = (lines: readonly (readonly [Point, Point])[]) =>
  pathData((sink) => {
    for (const line of lines) trace(sink, line)
  })

/** A smooth open curve through `points`. */
export const curve = (points: readonly Point[]) =>
  pathData((sink) => traceSmooth(sink, points, false))

/** A smooth closed shape through `points`. */
export const blob = (points: readonly Point[]) =>
  pathData((sink) => traceSmooth(sink, points, true))

/** A curve through `points` filled down to `bottom`, as hills or water are. */
export const area = (points: readonly Point[], bottom: number) =>
  pathData((sink) => {
    traceSmooth(sink, points, false)
    const [first] = points
    const last = points.at(-1) ?? first
    sink.lineTo(last[0], bottom)
    sink.lineTo(first[0], bottom)
    sink.close()
  })

/** Points `step` apart from the left edge, at the heights given. */
export const evenly = (step: number, heights: readonly number[]): Point[] =>
  heights.map((y, index) => [index * step, y])

/**
 * A whole circle of `radius`, clockwise from its top, so a trim starts at twelve o'clock; its
 * centre is `margin` in from the box's top and left, room for the stroke.
 */
export const circle = (radius: number, margin = 0) =>
  pathData((sink) => {
    const c = radius + margin
    const k = radius * CIRCLE_HANDLE
    sink.moveTo(c, margin)
    sink.cubicTo(c + k, margin, c + radius, c - k, c + radius, c)
    sink.cubicTo(c + radius, c + k, c + k, c + radius, c, c + radius)
    sink.cubicTo(c - k, c + radius, margin, c + k, margin, c)
    sink.cubicTo(margin, c - k, c - k, margin, c, margin)
  })
