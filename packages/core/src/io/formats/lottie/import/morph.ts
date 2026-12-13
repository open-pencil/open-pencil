import { uniq } from 'es-toolkit/array'

import type { VectorNetwork, WindingRule } from '@open-pencil/scene-graph'
import {
  sameShapeTopology,
  type Keyframe,
  type KeyframeTrack
} from '@open-pencil/scene-graph/motion'
import type { Vector } from '@open-pencil/scene-graph/primitives'
import { easingPreset } from '@open-pencil/scene-graph/variables'
import { maxOf, minOf } from '@open-pencil/std/arrays'

import type { Container, ImportContext } from './context'
import type { Contour } from './geometry'
import { stretchEasing } from './tracks'

/** How many shapes a second a path that several properties change is drawn at, joined straight. */
const SHAPE_SAMPLES_PER_SECOND = 30

/** How a vector layer's contours become its path, and where its box puts them. */
export interface PathDrawing {
  winding: WindingRule
  includeOpenRegions: boolean
  /** Where the layer's box starts, which its path is drawn from. */
  origin: Vector
}

/**
 * The contours as a vector layer's path, drawn from its box: a point for each of theirs and a
 * segment between each two, so a shape keeps every point a file gives it, even two at one place,
 * and turns into the next point by point. Closed contours, and open ones a fill paints, make the
 * region the layer's fills paint.
 */
export function contoursNetwork(contours: Contour[], drawing: PathDrawing): VectorNetwork {
  const { x, y } = drawing.origin
  const vertices: VectorNetwork['vertices'] = []
  const segments: VectorNetwork['segments'] = []
  const loops: number[][] = []
  for (const contour of contours) {
    const count = contour.points.length
    if (count < 2) continue
    const first = vertices.length
    for (const point of contour.points) vertices.push({ x: point.at.x - x, y: point.at.y - y })
    const loop: number[] = []
    for (let index = 0; index < (contour.closed ? count : count - 1); index++) {
      const from = contour.points[index]
      const to = contour.points[(index + 1) % count]
      loop.push(segments.length)
      segments.push({
        start: first + index,
        end: first + ((index + 1) % count),
        tangentStart: { x: from.after.x - from.at.x, y: from.after.y - from.at.y },
        tangentEnd: { x: to.before.x - to.at.x, y: to.before.y - to.at.y }
      })
    }
    if (contour.closed || drawing.includeOpenRegions) loops.push(loop)
  }
  const regions = loops.length > 0 ? [{ windingRule: drawing.winding, loops }] : []
  return { vertices, segments, regions }
}

/**
 * The most paths a shape track is sampled at, however long its keyframes run: each keeps a whole
 * path, and a file can time a change far past the composition's end.
 */
const MAX_SHAPE_SAMPLES = 600

/** How soon before a held shape jumps, in frames, the sampled track takes it last. */
const JUMP_FRAMES = 1e-3

/** The frames a shape track has keyframes at, and how the stretch arriving at each eases. */
function shapeFrames(
  changing: Contour[],
  frameRate: number
): { frame: number; keyframe?: Keyframe['easing'] }[] {
  const [only] = changing
  const keys = changing.length === 1 ? only.changes?.keys : null
  if (keys)
    return keys.map((key, index) => ({
      frame: key.frame,
      keyframe: index > 0 ? stretchEasing(keys[index - 1], 0) : undefined
    }))
  // Properties that change at their own times make one path, sampled and joined straight.
  const start = minOf(changing.map((contour) => contour.changes?.span.start ?? 0))
  const end = maxOf(changing.map((contour) => contour.changes?.span.end ?? 0))
  const steps = Math.min(
    MAX_SHAPE_SAMPLES,
    Math.max(1, Math.ceil(((end - start) / frameRate) * SHAPE_SAMPLES_PER_SECOND))
  )
  const grid = Array.from(
    { length: steps + 1 },
    (_, step) => start + ((end - start) * step) / steps
  )
  // Every source keyframe is kept, so a change between two samples is not lost; a held shape
  // jumps at the keyframe after it, taken just before and held up to it.
  const keyed = changing.flatMap((contour) => contour.changes?.frames ?? [])
  const jumps = new Set(changing.flatMap((contour) => contour.changes?.jumps ?? []))
  const before = [...jumps].map((frame) => frame - JUMP_FRAMES)
  return uniq([...grid, ...keyed, ...before, ...jumps])
    .filter((frame) => frame >= start && frame <= end)
    .toSorted((a, b) => a - b)
    .map((frame) => ({
      frame,
      ...(jumps.has(frame) && { keyframe: easingPreset('HOLD') })
    }))
}

/**
 * A track of a vector layer's shape over the composition, for contours that change: a keyframe
 * at each of their keyframes when one property changes them, else a path sampled over the time
 * they change. Null when nothing changes, or when the path would change how many points it has,
 * which a layer's shape cannot; the path then keeps its first shape.
 */
export function shapeTrack(
  ctx: ImportContext,
  container: Container,
  contours: Contour[],
  rest: VectorNetwork,
  drawing: PathDrawing
): KeyframeTrack | null {
  const changing = contours.filter((contour) => contour.changes)
  if (changing.length === 0) return null
  const keyframes: Keyframe[] = []
  for (const { frame, keyframe } of shapeFrames(changing, container.frameRate)) {
    const drawn = contours.map((contour) => contour.changes?.at(frame) ?? contour)
    const network = contoursNetwork(drawn, drawing)
    if (!sameShapeTopology(network, rest)) {
      ctx.warn(
        container.layerName,
        'shape-morph',
        'A path that gains or loses points, or opens or closes, keeps the layer at its first shape.'
      )
      return null
    }
    keyframes.push({
      time: container.timeOf(frame),
      value: { type: 'PATH', value: network },
      easing: keyframe ?? easingPreset('LINEAR')
    })
  }
  return { operation: 'SET', keyframes }
}
