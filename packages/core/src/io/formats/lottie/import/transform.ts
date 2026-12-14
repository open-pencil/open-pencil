import type { SceneNode } from '@open-pencil/scene-graph'
import { motionAddress, type KeyframeTrack } from '@open-pencil/scene-graph/motion'
import type { Vector } from '@open-pencil/scene-graph/primitives'
import { isRecord } from '@open-pencil/std/records'

import {
  childrenBounds,
  placeIn,
  shiftChildren,
  type Container,
  type ImportContext,
  type Space
} from './context'
import { straightenedPath } from './path'
import { asNumber, isAnimated, readProperty, restOf, type Property, asPair } from './read'
import { float, trackOf } from './tracks'

/** A Lottie transform as a layer or a group keeps it, its position whole or split in two. */
interface LottieTransformParts {
  anchor: unknown
  position: unknown
  positionX: unknown
  positionY: unknown
  scale: unknown
  rotation: unknown
  opacity: unknown
  skew: unknown
}

function transformParts(raw: unknown): LottieTransformParts {
  const ks = isRecord(raw) ? raw : {}
  // A position split in two keeps each axis as a property of its own.
  const split = isRecord(ks.p) && ks.p.s === true ? ks.p : null
  return {
    anchor: ks.a,
    position: split ? undefined : ks.p,
    positionX: split?.x,
    positionY: split?.y,
    scale: ks.s,
    rotation: ks.r ?? ks.rz,
    opacity: ks.o,
    skew: ks.sk
  }
}

/** A property's keyframe values along `dimension` of a pair, or its one number. */
const component = (dimension: number) => (value: unknown) =>
  asPair(value)?.[dimension] ?? asNumber(value)

/**
 * An angle as a layer keeps it, above -180° and up to 180°, as a saved document reads it back:
 * Lottie's own angles run past a turn.
 */
const layerAngle = (degrees: number) => 180 - ((((180 - degrees) % 360) + 360) % 360)

/**
 * Tracks of how far a layer moves from where it starts, in its parent's axes: its position
 * whole or split in two. Lottie moves along curves between keyframes and Motion moves straight,
 * so a curve is sampled.
 */
function positionTracks(
  parts: LottieTransformParts,
  rest: number[],
  parent: Container
): Record<string, KeyframeTrack> {
  const whole = parts.position ? readProperty(parts.position) : null
  const path = whole && straightenedPath(whole, parent.frameRate)
  const axes = [
    {
      field: 'translationX' as const,
      property: path ?? readProperty(parts.positionX),
      scale: parent.space.scale.x
    },
    {
      field: 'translationY' as const,
      property: path ?? readProperty(parts.positionY),
      scale: parent.space.scale.y
    }
  ]
  const tracks: Record<string, KeyframeTrack> = {}
  for (const [dimension, axis] of axes.entries()) {
    // A whole position holds both axes; a split one holds one number each.
    const at = path ? dimension : 0
    const track = trackOf(
      axis.property,
      parent.timeOf,
      (value) => {
        const reached = component(at)(value)
        return reached === null ? null : float((reached - rest[dimension]) * axis.scale)
      },
      at
    )
    if (track) tracks[motionAddress({ kind: 'motion', field: axis.field })] = track
  }
  return tracks
}

/** Tracks of a scale that changes, each axis eased as it is. */
function scaleTracks(scale: Property, parent: Container): Record<string, KeyframeTrack> {
  const tracks: Record<string, KeyframeTrack> = {}
  for (const [dimension, field] of (['scaleX', 'scaleY'] as const).entries()) {
    const track = trackOf(
      scale,
      parent.timeOf,
      (value) => {
        const reached = component(dimension)(value)
        return reached === null ? null : float(reached / 100)
      },
      dimension
    )
    if (track) tracks[motionAddress({ kind: 'motion', field })] = track
  }
  return tracks
}

/**
 * A layer's turn as a track: how far it turns from its rotation at rest, or all of it, held when
 * it does not change, when it goes on the track with a moving scale. Lottie turns clockwise on
 * screen, as a layer's rotation does; Motion's turn runs the other way.
 */
function turnTrack(
  rotation: Property | null,
  rest: number,
  onTrack: boolean,
  parent: Container
): Record<string, KeyframeTrack> {
  const from = onTrack ? 0 : rest
  let track: KeyframeTrack | null = null
  if (rotation?.animated)
    track = trackOf(rotation, parent.timeOf, (value) => {
      const reached = asNumber(value)
      return reached === null ? null : float(-(reached - from))
    })
  else if (onTrack) track = { operation: 'SET', keyframes: [constantKeyframe(-rest)] }
  return track ? { [motionAddress({ kind: 'motion', field: 'rotation' })]: track } : {}
}

/**
 * A frame for a Lottie layer or group, in `parent`, that moves as its transform does: centred on
 * its anchor, so Motion's turn and scale about a layer's centre are Lottie's about the anchor, at
 * the place, turn, and opacity the transform has at the start, and with tracks for what changes.
 * Returns the frame and where the layer's own space lands in it; once its content is in,
 * `centre` sizes it around the anchor.
 *
 * A scale that never changes is applied to the content, as Motion has no scale at rest; one that
 * changes is a scale track, with any turn on the track too, as Lottie turns after it scales.
 */
export function transformedFrame(
  ctx: ImportContext,
  parent: Container,
  raw: unknown,
  name: string,
  extra: Partial<SceneNode> = {},
  { opacity = true }: { opacity?: boolean } = {}
): { frame: SceneNode; host: string; inner: Space; centre: () => void } {
  const parts = transformParts(raw)
  const anchor = restOf(parts.anchor, asPair, [0, 0])
  if (restOf(parts.skew, asNumber, 0) !== 0 || isAnimated(parts.skew))
    ctx.warn(parent.layerName, 'skew', 'Skew is left out.')
  const inherited = parent.space.scale
  const {
    scaleProperty,
    scaleMoves,
    restScale,
    rotationProperty,
    restTurn,
    liftsScale,
    turnOnTrack
  } = turnAndScale(parts, inherited)
  const restPosition = restPositionOf(parts)
  const centre = placeIn(parent.space, restPosition)
  const restOpacity = restOf(parts.opacity, asNumber, 100) / 100

  const turn = turnTrack(rotationProperty, restTurn, turnOnTrack, parent)
  const tracks: Record<string, KeyframeTrack> = {
    ...positionTracks(parts, restPosition, parent),
    ...(scaleProperty?.animated && scaleTracks(scaleProperty, parent)),
    ...(liftsScale ? heldScaleTracks(inherited) : turn)
  }
  const add = (address: string, track: KeyframeTrack | null) => {
    if (track) tracks[address] = track
  }
  if (opacity) add('opacity', opacityTrack(parts.opacity, parent))

  const frame = ctx.graph.createNode('FRAME', parent.nodeId, {
    name,
    x: centre.x,
    y: centre.y,
    width: 0,
    height: 0,
    fills: [],
    clipsContent: false,
    rotation: turnOnTrack || liftsScale ? 0 : layerAngle(restTurn),
    opacity: opacity ? restOpacity : 1,
    ...(Object.keys(tracks).length > 0 && { keyframeTracks: tracks }),
    ...extra
  })
  // Inside the frame that stretches, the one that turns.
  const turning = liftsScale
    ? ctx.graph.createNode('FRAME', frame.id, {
        name: 'Turn',
        width: 0,
        height: 0,
        fills: [],
        clipsContent: false,
        rotation: layerAngle(restTurn),
        ...(Object.keys(turn).length > 0 && { keyframeTracks: turn })
      })
    : frame
  // The content's own space, its anchor at the frame's origin until the frame is centred on it,
  // scaled by every scale around it that never changes.
  const own = scaleMoves ? { x: 1, y: 1 } : { x: restScale[0], y: restScale[1] }
  const around = liftsScale ? { x: 1, y: 1 } : inherited
  const scale = { x: around.x * own.x, y: around.y * own.y }
  const inner: Space = { origin: { x: -scale.x * anchor[0], y: -scale.y * anchor[1] }, scale }
  // A moving anchor moves what the layer holds the other way, inside the frame that turns.
  const anchorTracks = anchorShift(anchorProperty(parts.anchor), anchor, scale, parent)
  const host = anchorTracks
    ? ctx.graph.createNode('FRAME', turning.id, {
        name: 'Anchor',
        width: 0,
        height: 0,
        fills: [],
        clipsContent: false,
        keyframeTracks: anchorTracks
      }).id
    : turning.id
  return {
    frame,
    host,
    inner,
    centre: () => {
      const bounds = childrenBounds(ctx.graph, host)
      const half = {
        x: bounds ? Math.max(Math.abs(bounds.minX), Math.abs(bounds.maxX), 0.5) : 0.5,
        y: bounds ? Math.max(Math.abs(bounds.minY), Math.abs(bounds.maxY), 0.5) : 0.5
      }
      shiftChildren(ctx.graph, host, half)
      for (const inside of new Set([host, turning.id]))
        if (inside !== frame.id)
          ctx.graph.updateNode(inside, { x: 0, y: 0, width: half.x * 2, height: half.y * 2 })
      // What is written into the frame later, such as a layer parented to this one, lands with it.
      inner.origin = { x: inner.origin.x + half.x, y: inner.origin.y + half.y }
      ctx.graph.updateNode(frame.id, {
        x: centre.x - half.x,
        y: centre.y - half.y,
        width: half.x * 2,
        height: half.y * 2
      })
    }
  }
}

const anchorProperty = (raw: unknown) => {
  const property = readProperty(raw)
  return property?.animated ? property : null
}

/** Translation tracks moving a layer's content by as much as its anchor moves, the other way. */
function anchorShift(
  property: Property | null,
  rest: number[],
  scale: Vector,
  parent: Container
): Record<string, KeyframeTrack> | null {
  if (!property) return null
  const tracks: Record<string, KeyframeTrack> = {}
  for (const [dimension, field] of (['translationX', 'translationY'] as const).entries()) {
    const factor = dimension === 0 ? scale.x : scale.y
    const track = trackOf(
      property,
      parent.timeOf,
      (value) => {
        const reached = component(dimension)(value)
        return reached === null ? null : float(-(reached - rest[dimension]) * factor)
      },
      dimension
    )
    if (track) tracks[motionAddress({ kind: 'motion', field })] = track
  }
  return Object.keys(tracks).length > 0 ? tracks : null
}

/** The track of a Lottie opacity, from 0 to 100, as a layer's from 0 to 1; null when it stays. */
export function opacityTrack(raw: unknown, container: Container): KeyframeTrack | null {
  return trackOf(readProperty(raw), container.timeOf, (value) => {
    const reached = asNumber(value)
    return reached === null ? null : float(reached / 100)
  })
}

/** Where a transform places its layer at rest: its position whole or split in two. */
const restPositionOf = (parts: LottieTransformParts) =>
  parts.position
    ? restOf(parts.position, asPair, [0, 0])
    : [restOf(parts.positionX, asNumber, 0), restOf(parts.positionY, asNumber, 0)]

/** How a transform scales and turns, and on which frame and track each goes. */
function turnAndScale(parts: LottieTransformParts, inherited: Vector) {
  const scaleProperty = readProperty(parts.scale)
  const scaleMoves = scaleProperty?.animated === true
  const restScale = restOf(parts.scale, asPair, [100, 100]).map((value) => value / 100)
  const rotationProperty = readProperty(parts.rotation)
  const restTurn = restOf(parts.rotation, asNumber, 0)
  const turns = rotationProperty?.animated === true || restTurn !== 0
  return {
    scaleProperty,
    scaleMoves,
    restScale,
    rotationProperty,
    restTurn,
    // An uneven scale from the layers around this one stretches it after it turns, which a frame
    // that turns cannot, as Motion scales a layer in its own axes: a frame around it takes it on.
    liftsScale: turns && !scaleMoves && Math.abs(inherited.x - inherited.y) > SAME_SCALE,
    // A turn goes on its track with a moving scale.
    turnOnTrack: scaleMoves && turns
  }
}

/** How far apart two axes' scales may be and still count as one even scale. */
const SAME_SCALE = 1e-9

/** Scale tracks that hold `scale` throughout. */
function heldScaleTracks(scale: Vector): Record<string, KeyframeTrack> {
  return {
    [motionAddress({ kind: 'motion', field: 'scaleX' })]: {
      operation: 'SET',
      keyframes: [constantKeyframe(scale.x)]
    },
    [motionAddress({ kind: 'motion', field: 'scaleY' })]: {
      operation: 'SET',
      keyframes: [constantKeyframe(scale.y)]
    }
  }
}

/** A keyframe holding `value` from the timeline's start, as a track that never changes. */
function constantKeyframe(value: number) {
  return { time: 0, value: float(value), easing: { easing: 'LINEAR' as const } }
}
