import type { CanvasKit, Path } from '@open-pencil/canvaskit'
import type { Mat3 } from '@open-pencil/scene-graph/matrix'
import type { PathSink } from '@open-pencil/scene-graph/paths'

import { tracePath } from '#core/canvas/paths/verbs'

import type { LottieBezier, LottiePoint } from './model'

/** Points closer than this are the same vertex, as a contour closing on its start. */
const SAME_POINT = 1e-6

const near = (a: LottiePoint, b: LottiePoint) =>
  Math.abs(a[0] - b[0]) < SAME_POINT && Math.abs(a[1] - b[1]) < SAME_POINT

/**
 * A sink writing each contour as a Lottie contour into `out`, moved by `offset`: its vertices,
 * and the control points of the curves either side of each as tangents relative to it. A contour
 * that closes on its start keeps that vertex once.
 */
export function lottieBezierSink(
  out: LottieBezier[],
  [dx, dy]: LottiePoint = [0, 0]
): PathSink & { end(): void } {
  let current: LottieBezier | null = null
  const finish = () => {
    if (current && current.v.length > 0) out.push(current)
    current = null
  }
  const last = (shape: LottieBezier) => shape.v.length - 1
  return {
    end: finish,
    moveTo(x, y) {
      finish()
      current = { c: false, v: [[x + dx, y + dy]], i: [[0, 0]], o: [[0, 0]] }
    },
    lineTo(x, y) {
      // Every contour a path traces starts with a move.
      if (!current) return
      current.v.push([x + dx, y + dy])
      current.i.push([0, 0])
      current.o.push([0, 0])
    },
    cubicTo(x1, y1, x2, y2, x, y) {
      if (!current) return
      const from = current.v[last(current)]
      current.o[last(current)] = [x1 + dx - from[0], y1 + dy - from[1]]
      current.v.push([x + dx, y + dy])
      current.i.push([x2 - x, y2 - y])
      current.o.push([0, 0])
    },
    close() {
      if (!current) return
      current.c = true
      const end = last(current)
      // A contour that runs back to its start ends on the start's own vertex.
      if (end > 0 && near(current.v[end], current.v[0])) {
        current.i[0] = current.i[end]
        current.v.pop()
        current.i.pop()
        current.o.pop()
      }
      finish()
    }
  }
}

/** A contour moved by `matrix`: its vertices mapped, and its tangents turned and scaled with them. */
export function transformedBezier(bezier: LottieBezier, matrix: Mat3): LottieBezier {
  const [a, b, tx, c, d, ty] = matrix
  const linear = ([x, y]: LottiePoint): LottiePoint => [a * x + b * y, c * x + d * y]
  return {
    c: bezier.c,
    v: bezier.v.map(([x, y]) => [a * x + b * y + tx, c * x + d * y + ty]),
    i: bezier.i.map(linear),
    o: bezier.o.map(linear)
  }
}

/** A CanvasKit path as Lottie contours, each placed by `offset`. */
export function pathToLottie(
  ck: CanvasKit,
  path: Path,
  offset: LottiePoint = [0, 0]
): LottieBezier[] {
  const out: LottieBezier[] = []
  const sink = lottieBezierSink(out, offset)
  tracePath(ck, path, sink)
  // An open contour ends with the path.
  sink.end()
  return out
}
