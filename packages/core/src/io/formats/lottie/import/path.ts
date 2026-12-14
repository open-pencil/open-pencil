import { cubicPoint } from '@open-pencil/scene-graph/geometry'
import { segmentProgress } from '@open-pencil/scene-graph/motion'

import { asNumbers, type Key, type Property } from './read'
import { stretchEasing } from './tracks'

/** How many points a curved stretch is sampled at a second of its timeline, its ends included. */
const PATH_SAMPLES_PER_SECOND = 30

/**
 * The most points one curved stretch is sampled at, however long it lasts: a file can time a
 * stretch far past the composition's end, where nothing of it shows.
 */
const MAX_STRETCH_SAMPLES = 1200

/** How finely a curve is measured to find a point a given share of the way along it. */
const ARC_STEPS = 64

type Point = [number, number]

const vector = ([x, y]: Point) => ({ x, y })

function cubicAt(points: Point[], t: number): Point {
  const [p0, p1, p2, p3] = points.map(vector)
  const { x, y } = cubicPoint(p0, p1, p2, p3, t)
  return [x, y]
}

/** The point `share` of the curve's length along it, as Lottie moves a layer along a path. */
function alongCurve(points: Point[], lengths: number[], share: number): Point {
  const total = lengths[lengths.length - 1]
  if (total === 0) return cubicAt(points, share)
  const wanted = share * total
  let step = 1
  while (step < lengths.length - 1 && lengths[step] < wanted) step++
  const before = lengths[step - 1]
  const span = lengths[step] - before
  const t = (step - 1 + (span > 0 ? (wanted - before) / span : 0)) / ARC_STEPS
  return cubicAt(points, t)
}

const STRAIGHT = { x: 0, y: 0 }
const DIAGONAL = { x: 1, y: 1 }

/** Whether a position moves along a curve between any two of its keyframes. */
export const movesAlongCurve = (property: Property) =>
  property.animated &&
  property.keys.some(
    (key) =>
      key.spatial !== undefined &&
      [...key.spatial.out, ...key.spatial.in].some((value) => value !== 0)
  )

/**
 * A position's keyframes with each curved stretch sampled into straight ones, as Motion moves a
 * layer in straight lines: points along the curve, each as far along it as the stretch's easing
 * has the layer at that moment, joined straight. Straight stretches stay as they are.
 */
export function straightenedPath(property: Property, frameRate: number): Property {
  if (!property.animated) return property
  const keys: Key[] = []
  for (const [index, key] of property.keys.entries()) {
    const next = property.keys.at(index + 1)
    const from = asNumbers(key.value, 2)
    const to = next && asNumbers(next.value, 2)
    if (!next || !key.spatial || key.hold || !from || !to) {
      keys.push(key)
      continue
    }
    const points: Point[] = [
      [from[0], from[1]],
      [from[0] + (key.spatial.out[0] ?? 0), from[1] + (key.spatial.out[1] ?? 0)],
      [to[0] + (key.spatial.in[0] ?? 0), to[1] + (key.spatial.in[1] ?? 0)],
      [to[0], to[1]]
    ]
    const lengths = [0]
    let previous = points[0]
    for (let step = 1; step <= ARC_STEPS; step++) {
      const point = cubicAt(points, step / ARC_STEPS)
      lengths.push(lengths[step - 1] + Math.hypot(point[0] - previous[0], point[1] - previous[1]))
      previous = point
    }
    const easing = stretchEasing(key, 0)
    const frames = next.frame - key.frame
    const steps = Math.min(
      MAX_STRETCH_SAMPLES,
      Math.max(4, Math.ceil((frames / frameRate) * PATH_SAMPLES_PER_SECOND))
    )
    for (let step = 0; step < steps; step++) {
      const share = segmentProgress(easing, step, steps)
      keys.push({
        frame: key.frame + (frames * step) / steps,
        value: alongCurve(points, lengths, share),
        out: STRAIGHT,
        in: DIAGONAL,
        hold: false
      })
    }
  }
  return { animated: true, keys }
}
