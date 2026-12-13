import type { VectorNetwork } from '../types'
import type { ShapeTrackData } from './schema'
import type { KeyframeTrack } from './types'

/**
 * Whether two paths are drawn by the same points joined the same way, so one can turn into the
 * other point by point: as many points, each segment between the same two.
 */
export function sameShapeTopology(a: VectorNetwork, b: VectorNetwork): boolean {
  return (
    a.vertices.length === b.vertices.length &&
    a.segments.length === b.segments.length &&
    a.segments.every(
      (segment, index) =>
        segment.start === b.segments[index].start && segment.end === b.segments[index].end
    )
  )
}

const mix = (from: number, to: number, progress: number) => from + (to - from) * progress

/**
 * The path `progress` of the way from one shape to another, each point and handle moving
 * straight between them, as Lottie morphs a path; null for shapes of different points.
 */
export function mixShapes(
  from: VectorNetwork,
  to: VectorNetwork,
  progress: number
): VectorNetwork | null {
  if (!sameShapeTopology(from, to)) return null
  return {
    vertices: from.vertices.map((vertex, index) => ({
      ...vertex,
      x: mix(vertex.x, to.vertices[index].x, progress),
      y: mix(vertex.y, to.vertices[index].y, progress)
    })),
    segments: from.segments.map((segment, index) => {
      const target = to.segments[index]
      return {
        ...segment,
        tangentStart: {
          x: mix(segment.tangentStart.x, target.tangentStart.x, progress),
          y: mix(segment.tangentStart.y, target.tangentStart.y, progress)
        },
        tangentEnd: {
          x: mix(segment.tangentEnd.x, target.tangentEnd.x, progress),
          y: mix(segment.tangentEnd.y, target.tangentEnd.y, progress)
        }
      }
    }),
    regions: from.regions
  }
}

/**
 * A layer's path drawn in `shape`: its points and handles where the shape has them, and the rest
 * (its fill regions, each point's cap and join) its own. Null when the shape has other points
 * than the layer's path, as after the path was edited, which then stays as it is.
 */
export function shapeOnLayer(own: VectorNetwork, shape: VectorNetwork): VectorNetwork | null {
  return mixShapes(own, shape, 1)
}

/** A shape's points and handles in order: every point's x and y, then each segment's handles. */
function shapePoints(shape: VectorNetwork): number[] {
  return [
    ...shape.vertices.flatMap((vertex) => [vertex.x, vertex.y]),
    ...shape.segments.flatMap(({ tangentStart, tangentEnd }) => [
      tangentStart.x,
      tangentStart.y,
      tangentEnd.x,
      tangentEnd.y
    ])
  ]
}

/** `own` path moved to `points` as `shapePoints` lists them; null for a list of another length. */
function shapeOfPoints(own: VectorNetwork, points: readonly number[]): VectorNetwork | null {
  const handles = own.vertices.length * 2
  if (points.length !== handles + own.segments.length * 4) return null
  return {
    vertices: own.vertices.map((vertex, index) => ({
      ...vertex,
      x: points[index * 2],
      y: points[index * 2 + 1]
    })),
    segments: own.segments.map((segment, index) => {
      const at = handles + index * 4
      return {
        ...segment,
        tangentStart: { x: points[at], y: points[at + 1] },
        tangentEnd: { x: points[at + 2], y: points[at + 3] }
      }
    }),
    regions: own.regions
  }
}

/**
 * A shape track as a file keeps it beside a layer whose path is `own`; null when a keyframe's
 * shape has other points than the path, which could not be read back.
 */
export function shapeTrackData(track: KeyframeTrack, own: VectorNetwork): ShapeTrackData | null {
  const keyframes: ShapeTrackData['keyframes'] = []
  for (const keyframe of track.keyframes) {
    const { value } = keyframe
    if (value.type !== 'PATH' || !sameShapeTopology(value.value, own)) return null
    keyframes.push({
      time: keyframe.time,
      easing: keyframe.easing,
      ...(keyframe.easingVariableId && { easingVariableId: keyframe.easingVariableId }),
      points: shapePoints(value.value)
    })
  }
  return { operation: track.operation, keyframes }
}

/**
 * A shape track read back beside a layer whose path is `own`; null when the path no longer has
 * the points it was saved with, as after an edit elsewhere, so the path stays as it is.
 */
export function shapeTrackOfData(data: ShapeTrackData, own: VectorNetwork): KeyframeTrack | null {
  const keyframes: KeyframeTrack['keyframes'] = []
  for (const keyframe of data.keyframes) {
    const shape = shapeOfPoints(own, keyframe.points)
    if (!shape) return null
    keyframes.push({
      time: keyframe.time,
      value: { type: 'PATH', value: shape },
      easing: keyframe.easing,
      ...(keyframe.easingVariableId && { easingVariableId: keyframe.easingVariableId })
    })
  }
  return { operation: data.operation, keyframes }
}
