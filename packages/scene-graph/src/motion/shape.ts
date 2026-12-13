import type { SceneNode, VectorNetwork } from '../types'
import { SHAPE_ADDRESS } from './fields'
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

/** A shape's points: every point's x and y, in order. */
const shapePoints = (shape: VectorNetwork) => shape.vertices.flatMap(({ x, y }) => [x, y])

/** A shape's segments: for each, its two points' indexes and its two handles. */
const shapeSegments = (shape: VectorNetwork) =>
  shape.segments.flatMap(({ start, end, tangentStart, tangentEnd }) => [
    start,
    end,
    tangentStart.x,
    tangentStart.y,
    tangentEnd.x,
    tangentEnd.y
  ])

/** How many numbers a segment takes in `shapeSegments`. */
const SEGMENT_NUMBERS = 6

/**
 * A shape as a file kept it, put on `own`, the layer's path as read: with its regions and each
 * point's cap and join when the two are drawn alike, as the shape was taken from it, or as a path
 * of its own otherwise, which a layer edited since keeps but does not draw. Null for lists that
 * describe no path.
 */
function shapeOfData(
  points: readonly number[],
  segments: readonly number[],
  own: VectorNetwork | null
): VectorNetwork | null {
  if (points.length % 2 !== 0 || segments.length % SEGMENT_NUMBERS !== 0) return null
  const count = points.length / 2
  const vertices = Array.from({ length: count }, (_, index) => ({
    ...own?.vertices[index],
    x: points[index * 2],
    y: points[index * 2 + 1]
  }))
  const read: VectorNetwork['segments'] = []
  for (let at = 0; at < segments.length; at += SEGMENT_NUMBERS) {
    const [start, end, sx, sy, ex, ey] = segments.slice(at, at + SEGMENT_NUMBERS)
    if (!Number.isInteger(start) || !Number.isInteger(end)) return null
    if (start < 0 || end < 0 || start >= count || end >= count) return null
    read.push({
      ...own?.segments[at / SEGMENT_NUMBERS],
      start,
      end,
      tangentStart: { x: sx, y: sy },
      tangentEnd: { x: ex, y: ey }
    })
  }
  const shape: VectorNetwork = { vertices, segments: read, regions: [] }
  return own && sameShapeTopology(own, shape) ? { ...shape, regions: own.regions } : shape
}

/**
 * A shape track as a file keeps it beside its layer, each keyframe's whole path, so it reads back
 * whatever became of the layer's own. `variableId` names an easing variable as the file does.
 */
export function shapeTrackData(
  track: KeyframeTrack,
  variableId: (id: string) => string = (id) => id
): ShapeTrackData | null {
  const keyframes: ShapeTrackData['keyframes'] = []
  for (const keyframe of track.keyframes) {
    const { value } = keyframe
    if (value.type !== 'PATH') return null
    keyframes.push({
      time: keyframe.time,
      easing: keyframe.easing,
      ...(keyframe.easingVariableId && { easingVariableId: variableId(keyframe.easingVariableId) }),
      points: shapePoints(value.value),
      segments: shapeSegments(value.value)
    })
  }
  return { operation: track.operation, keyframes }
}

/**
 * A shape track read back beside a layer whose path is `own`; null for a keyframe that describes
 * no path. A layer whose path has other points than the track's keeps the track and stays as it
 * is while it plays.
 */
export function shapeTrackOfData(
  data: ShapeTrackData,
  own: VectorNetwork | null
): KeyframeTrack | null {
  const keyframes: KeyframeTrack['keyframes'] = []
  for (const keyframe of data.keyframes) {
    const shape = shapeOfData(keyframe.points, keyframe.segments, own)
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

/**
 * A shape track scaled with its layer's path, so each shape keeps fitting it; undefined for a
 * layer without one or a resize that changes nothing.
 */
export function scaledShapeTracks(
  tracks: SceneNode['keyframeTracks'] | undefined,
  scale: (network: VectorNetwork) => VectorNetwork | null
): SceneNode['keyframeTracks'] | undefined {
  const shape = tracks?.[SHAPE_ADDRESS]
  if (!tracks || !shape) return undefined
  return {
    ...tracks,
    [SHAPE_ADDRESS]: {
      ...shape,
      keyframes: shape.keyframes.map((keyframe) => {
        const scaled = keyframe.value.type === 'PATH' ? scale(keyframe.value.value) : null
        return scaled ? { ...keyframe, value: { type: 'PATH', value: scaled } } : keyframe
      })
    }
  }
}
