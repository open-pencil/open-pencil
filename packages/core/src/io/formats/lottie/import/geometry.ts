import Matrix, { type Mat3 } from '@open-pencil/scene-graph/matrix'
import { svgPathSink } from '@open-pencil/scene-graph/paths'
import type { Vector } from '@open-pencil/scene-graph/primitives'

import type { ImportContext } from './context'
import { asBezier, asNumber, isAnimated, readProperty, restOf, type Bezier, asPair } from './read'

/** A contour in the layer it lands in: its vertices, and the control points either side of each. */
export interface Contour {
  closed: boolean
  points: { at: Vector; before: Vector; after: Vector }[]
  /** The rectangle or ellipse it was drawn from, and where its space lands, when it changes. */
  source?: { item: Record<string, unknown>; matrix: Mat3 }
}

/** How far a Bézier's control points sit along a quarter circle's tangents, as a share of its radius. */
const KAPPA = 0.5519150244935105

function bezierContour(bezier: Bezier, matrix: Mat3): Contour {
  return {
    closed: bezier.c === true,
    points: bezier.v.map((point, index) => {
      const into = bezier.i[index] ?? [0, 0]
      const out = bezier.o[index] ?? [0, 0]
      return {
        at: Matrix.mapPoint(matrix, { x: point[0], y: point[1] }),
        before: Matrix.mapPoint(matrix, { x: point[0] + into[0], y: point[1] + into[1] }),
        after: Matrix.mapPoint(matrix, { x: point[0] + out[0], y: point[1] + out[1] })
      }
    })
  }
}

/** A Lottie rectangle, from its centre, size, and corner roundness, clockwise from its top right. */
function rectangleBezier(centre: number[], size: number[], roundness: number): Bezier {
  const [cx, cy] = centre
  const [w, h] = size
  const r = Math.min(roundness, w / 2, h / 2)
  const [l, t, rt, b] = [cx - w / 2, cy - h / 2, cx + w / 2, cy + h / 2]
  const k = r * KAPPA
  if (r <= 0)
    return {
      c: true,
      v: [
        [rt, t],
        [rt, b],
        [l, b],
        [l, t]
      ],
      i: [
        [0, 0],
        [0, 0],
        [0, 0],
        [0, 0]
      ],
      o: [
        [0, 0],
        [0, 0],
        [0, 0],
        [0, 0]
      ]
    }
  return {
    c: true,
    v: [
      [rt - r, t],
      [rt, t + r],
      [rt, b - r],
      [rt - r, b],
      [l + r, b],
      [l, b - r],
      [l, t + r],
      [l + r, t]
    ],
    i: [
      [0, 0],
      [0, -k],
      [0, 0],
      [k, 0],
      [0, 0],
      [0, k],
      [0, 0],
      [-k, 0]
    ],
    o: [
      [k, 0],
      [0, 0],
      [0, k],
      [0, 0],
      [-k, 0],
      [0, 0],
      [0, -k],
      [0, 0]
    ]
  }
}

/** A Lottie ellipse from its centre and size, clockwise from its top. */
function ellipseBezier(centre: number[], size: number[]): Bezier {
  const [cx, cy] = centre
  const rx = size[0] / 2
  const ry = size[1] / 2
  return {
    c: true,
    v: [
      [cx, cy - ry],
      [cx + rx, cy],
      [cx, cy + ry],
      [cx - rx, cy]
    ],
    i: [
      [-rx * KAPPA, 0],
      [0, -ry * KAPPA],
      [rx * KAPPA, 0],
      [0, ry * KAPPA]
    ],
    o: [
      [rx * KAPPA, 0],
      [0, ry * KAPPA],
      [-rx * KAPPA, 0],
      [0, -ry * KAPPA]
    ]
  }
}

/** The most points a star or polygon is drawn with, past what any drawing tells apart. */
const MAX_POLYSTAR_POINTS = 1000

/** A Lottie star (`sy` 1) or polygon (`sy` 2), its points straight, from its top. */
function polystarBezier(item: Record<string, unknown>): Bezier {
  const points = Math.min(
    MAX_POLYSTAR_POINTS,
    Math.max(3, Math.round(restOf(item.pt, asNumber, 5)))
  )
  const centre = restOf(item.p, asPair, [0, 0])
  const outer = restOf(item.or, asNumber, 0)
  const inner = restOf(item.ir, asNumber, 0)
  const turn = (restOf(item.r, asNumber, 0) * Math.PI) / 180
  const star = item.sy !== 2
  const corners = star ? points * 2 : points
  const v: [number, number][] = []
  for (let index = 0; index < corners; index++) {
    const radius = star && index % 2 === 1 ? inner : outer
    const angle = turn - Math.PI / 2 + (index * 2 * Math.PI) / corners
    v.push([centre[0] + radius * Math.cos(angle), centre[1] + radius * Math.sin(angle)])
  }
  const flat = v.map((): [number, number] => [0, 0])
  return { c: true, v, i: flat, o: flat.map((point) => [...point] as [number, number]) }
}

/** A contour run the other way, as a path drawn counter-clockwise (`d` 3) is. */
function reversed(contour: Contour): Contour {
  return {
    closed: contour.closed,
    points: contour.points
      .toReversed()
      .map((point) => ({ at: point.at, before: point.after, after: point.before }))
  }
}

/** The contours a path item draws at the start, in the layer it lands in. */
export function itemContours(
  ctx: ImportContext,
  layerName: string,
  item: Record<string, unknown>,
  matrix: Mat3
): Contour[] {
  let bezier: Bezier | null = null
  if (item.ty === 'sh') {
    const property = readProperty(item.ks)
    if (property?.animated)
      ctx.warn(layerName, 'shape-morph', 'A path that changes shape keeps its first shape.')
    bezier = restOf(item.ks, asBezier, null)
  } else if (item.ty === 'rc') {
    bezier = rectangleBezier(
      restOf(item.p, asPair, [0, 0]),
      restOf(item.s, asPair, [0, 0]),
      restOf(item.r, asNumber, 0)
    )
  } else if (item.ty === 'el') {
    bezier = ellipseBezier(restOf(item.p, asPair, [0, 0]), restOf(item.s, asPair, [0, 0]))
  } else if (item.ty === 'sr') {
    bezier = polystarBezier(item)
  }
  if (!bezier || bezier.v.length === 0) return []
  const drawn = bezierContour(bezier, matrix)
  const contour = item.d === 3 ? reversed(drawn) : drawn
  const changes = ['p', 's', 'r'].some((key) => isAnimated(item[key]))
  return [
    changes && (item.ty === 'rc' || item.ty === 'el')
      ? { ...contour, source: { item, matrix } }
      : contour
  ]
}

/** Contours as SVG path data, every coordinate as it is. */
export function pathData(contours: Contour[]): string {
  const parts: string[] = []
  const sink = svgPathSink(parts, (value) => value)
  for (const contour of contours) {
    const first = contour.points.at(0)
    if (!first) continue
    const rest = contour.points.slice(1)
    sink.moveTo(first.at.x, first.at.y)
    let previous = first
    for (const point of [...rest, ...(contour.closed ? [first] : [])]) {
      sink.cubicTo(
        previous.after.x,
        previous.after.y,
        point.before.x,
        point.before.y,
        point.at.x,
        point.at.y
      )
      previous = point
    }
    if (contour.closed) sink.close()
  }
  return parts.join('')
}
