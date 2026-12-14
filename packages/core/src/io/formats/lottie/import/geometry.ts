import Matrix, { type Mat3 } from '@open-pencil/scene-graph/matrix'
import { segmentProgress } from '@open-pencil/scene-graph/motion'
import type { Vector } from '@open-pencil/scene-graph/primitives'
import { maxOf, minOf } from '@open-pencil/std/arrays'
import { isRecord } from '@open-pencil/std/records'

import { movesAlongCurve, straightenedPath } from './path'
import {
  asBezier,
  asNumber,
  asPair,
  readProperty,
  restOf,
  type Bezier,
  type Key,
  type Property
} from './read'
import { holdEnds, stretchEasing, stretchIndex, valueAt } from './tracks'

/** How a contour changes over the composition, when its item's properties move. */
export interface ShapeChange {
  /** The contour at a frame of the composition. */
  at(frame: number): Contour
  /** The keyframes it changes at, when one property moves it and eases both its axes alike. */
  keys: Key[] | null
  /** The first and last frames it changes between. */
  span: { start: number; end: number }
  /** Every frame a property that changes it has a keyframe at, which sampling keeps. */
  frames: number[]
  /** The frames where a held value jumps, which sampling holds up to. */
  jumps: number[]
}

/** A contour in the layer it lands in: its vertices, and the control points either side of each. */
export interface Contour {
  closed: boolean
  points: { at: Vector; before: Vector; after: Vector }[]
  /** The rectangle or ellipse it was drawn from, and where its space lands, when it changes. */
  source?: { item: Record<string, unknown>; matrix: Mat3 }
  changes?: ShapeChange
}

/** How a path item's properties are read: as they start, or at a frame of the composition. */
interface Reading {
  number(raw: unknown, fallback: number): number
  pair(raw: unknown, fallback: number[]): number[]
  bezier(raw: unknown): Bezier | null
}

const AT_REST: Reading = {
  number: (raw, fallback) => restOf(raw, asNumber, fallback),
  pair: (raw, fallback) => restOf(raw, asPair, fallback),
  bezier: (raw) => restOf(raw, asBezier, null)
}

const mix = (from: number, to: number, share: number) => from + (to - from) * share

/** Two Béziers `share` of the way from one to the other, point by point; null unless alike. */
function mixBeziers(from: Bezier, to: Bezier, share: number): Bezier | null {
  if (from.v.length !== to.v.length) return null
  const points = (a: number[][], b: number[][]) =>
    a.map((point, index): [number, number] => [
      mix(point[0], b[index]?.[0] ?? point[0], share),
      mix(point[1], b[index]?.[1] ?? point[1], share)
    ])
  return { c: from.c, v: points(from.v, to.v), i: points(from.i, to.i), o: points(from.o, to.o) }
}

/** A path property's Bézier at `frame`, eased between its keyframes as Lottie morphs it. */
function bezierAt(property: Property, frame: number): Bezier | null {
  if (!property.animated) return asBezier(property.value)
  const { keys } = property
  if (frame <= keys[0].frame) return asBezier(keys[0].value)
  const index = stretchIndex(keys, frame)
  const key = keys[index]
  if (index + 1 >= keys.length) return asBezier(key.value)
  const next = keys[index + 1]
  const from = asBezier(key.value)
  const to = asBezier(next.value)
  if (!from || !to) return from ?? to
  const share = segmentProgress(stretchEasing(key, 0), frame - key.frame, next.frame - key.frame)
  // A path whose points change in number holds until its next keyframe.
  return mixBeziers(from, to, share) ?? from
}

/** The samples a curved position is read from, by the file's own property, made once each. */
const straightened = new WeakMap<object, Property | null>()

/** A position property as it is read along its curve, straightened once; the property itself otherwise. */
function alongCurve(raw: unknown): Property | null {
  const cached = isRecord(raw) ? straightened.get(raw) : undefined
  if (cached !== undefined) return cached
  const property = readProperty(raw)
  const along = property && movesAlongCurve(property) ? straightenedPath(property, 30) : property
  if (isRecord(raw)) straightened.set(raw, along)
  return along
}

/** How a path item's properties are read at `frame`. */
function readingAt(frame: number): Reading {
  const at = (raw: unknown, read: (value: unknown) => number | null, dimension: number) => {
    const property = readProperty(raw)
    return property ? valueAt(property, frame, read, dimension) : null
  }
  return {
    number: (raw, fallback) => at(raw, asNumber, 0) ?? fallback,
    pair: (raw, fallback) => {
      // A position along a curve is read where the curve has it, not between its ends.
      const along = alongCurve(raw)
      return [0, 1].map((dimension) =>
        along
          ? valueAt(along, frame, (value) => asPair(value)?.[dimension] ?? null, dimension)
          : fallback[dimension]
      )
    },
    bezier: (raw) => {
      const property = readProperty(raw)
      return property && bezierAt(property, frame)
    }
  }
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
function polystarBezier(item: Record<string, unknown>, read: Reading): Bezier {
  const points = Math.min(MAX_POLYSTAR_POINTS, Math.max(3, Math.round(read.number(item.pt, 5))))
  const centre = read.pair(item.p, [0, 0])
  const outer = read.number(item.or, 0)
  const inner = read.number(item.ir, 0)
  const turn = (read.number(item.r, 0) * Math.PI) / 180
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

/** What a path item draws, read by `read`, as a Lottie Bézier; null for an item that draws none. */
function itemBezier(item: Record<string, unknown>, read: Reading): Bezier | null {
  if (item.ty === 'sh') return read.bezier(item.ks)
  if (item.ty === 'rc')
    return rectangleBezier(
      read.pair(item.p, [0, 0]),
      read.pair(item.s, [0, 0]),
      read.number(item.r, 0)
    )
  if (item.ty === 'el') return ellipseBezier(read.pair(item.p, [0, 0]), read.pair(item.s, [0, 0]))
  if (item.ty === 'sr') return polystarBezier(item, read)
  return null
}

/** The properties that change what each kind of path item draws. */
const SHAPE_PROPERTIES: Record<string, readonly string[]> = {
  sh: ['ks'],
  rc: ['p', 's', 'r'],
  el: ['p', 's'],
  sr: ['p', 'r', 'pt', 'ir', 'or', 'is', 'os']
}

/**
 * Properties whose change moves a path's points along curves, not straight: a star's turn. Motion
 * moves each point straight between keyframes, so their paths are sampled.
 */
const CURVING_PROPERTIES: Record<string, readonly string[]> = { sr: ['r'] }

/** Whether every keyframe eases each axis alike, so one easing serves them all. */
function easesAxesAlike(keys: readonly Key[]): boolean {
  const alike = (value: number | number[] | undefined) =>
    !Array.isArray(value) || value.every((item) => item === value[0])
  return keys.every(
    (key) => alike(key.out?.x) && alike(key.out?.y) && alike(key.in?.x) && alike(key.in?.y)
  )
}

/** How a path item's contour changes, or undefined for one that stays as it starts. */
function shapeChange(
  item: Record<string, unknown>,
  place: (bezier: Bezier) => Contour,
  rest: Contour
): ShapeChange | undefined {
  const kind = String(item.ty)
  const changed = (SHAPE_PROPERTIES[kind] ?? []).filter(
    (key) => readProperty(item[key])?.animated === true
  )
  const moving = changed.flatMap((key) => {
    const property = readProperty(item[key])
    return property?.animated ? [property.keys] : []
  })
  if (moving.length === 0) return undefined
  // A position moving along a curve moves the points along it too.
  const curved = changed.some((key) => {
    const property = readProperty(item[key])
    return key === 'p' && property !== null && movesAlongCurve(property)
  })
  const straight = !curved && !changed.some((key) => CURVING_PROPERTIES[kind]?.includes(key))
  const [only] = moving
  const frames = moving.flat().map((key) => key.frame)
  const jumps = changed.flatMap((key) => {
    const property = readProperty(item[key])
    return property ? holdEnds(property) : []
  })
  return {
    at: (frame) => {
      const bezier = itemBezier(item, readingAt(frame))
      return bezier && bezier.v.length > 0 ? place(bezier) : rest
    },
    keys: straight && moving.length === 1 && easesAxesAlike(only) ? only : null,
    span: { start: minOf(frames), end: maxOf(frames) },
    frames,
    jumps
  }
}

/** The contours a path item draws at the start, in the layer it lands in, and how they change. */
export function itemContours(item: Record<string, unknown>, matrix: Mat3): Contour[] {
  const bezier = itemBezier(item, AT_REST)
  if (!bezier || bezier.v.length === 0) return []
  const place = (drawn: Bezier) => {
    const contour = bezierContour(drawn, matrix)
    return item.d === 3 ? reversed(contour) : contour
  }
  const contour = place(bezier)
  const changes = shapeChange(item, place, contour)
  if (!changes) return [contour]
  // A box that changes alone becomes a rectangle or ellipse layer that changes size.
  const box = item.ty === 'rc' || item.ty === 'el'
  return [{ ...contour, changes, ...(box && { source: { item, matrix } }) }]
}
