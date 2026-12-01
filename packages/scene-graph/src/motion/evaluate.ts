import type { SceneGraph } from '../graph'
import { counterAxisSpacingOf } from '../layout/spacing'
import type { Color } from '../primitives'
import type { Easing, SceneNode } from '../types'
import {
  bezierPosition,
  easingBezier,
  easingSpring,
  isEasing,
  springBounce,
  settleSpan,
  springPosition
} from '../variables/easing'
import { liveVariable } from '../variables/motion'
import { effectFieldValue } from './effects'
import { motionFieldRest, motionTarget, type MotionTarget } from './fields'
import { layerTracks } from './presets'
import type { Keyframe, KeyframeTrack, KeyframeValue } from './types'

/**
 * How far a spring fitted into a segment is `seconds` in: a spring with the easing's bounce,
 * sped up or slowed down so it settles exactly when the segment ends, as Figma fits its springs
 * between keyframes.
 */
function segmentSpringPosition(easing: Easing, seconds: number, duration: number): number {
  const spring = easingSpring(easing)
  if (!spring) return seconds / duration
  const ratio = 1 - springBounce(spring)
  // An undamped spring never settles, so there is no span to fit: it swings at its own
  // frequency, without growing, and the segment ends on its value.
  if (!(ratio > 0))
    return springPosition({ ...spring, damping: Math.max(0, spring.damping) }, seconds)
  // Fitted, the spring settles as the segment ends: its span at a frequency of 1, over the time.
  const frequency = settleSpan(ratio) / duration
  return springPosition(
    { stiffness: frequency * frequency, damping: 2 * ratio * frequency, mass: 1 },
    seconds
  )
}

/**
 * How far along a segment of `duration` seconds the value is `seconds` in, from 0 to 1, by the
 * easing of the keyframe it arrives at; a spring or a back curve may pass 1 on its way.
 */
export function segmentProgress(easing: Easing, seconds: number, duration: number): number {
  if (seconds >= duration) return 1
  if (seconds <= 0) return 0
  if (easing.easing === 'HOLD') return 0
  if (easingSpring(easing)) return segmentSpringPosition(easing, seconds, duration)
  const bezier = easingBezier(easing)
  const progress = seconds / duration
  // A curve along the diagonal is linear: exact, without solving it.
  if (!bezier || (bezier.x1 === bezier.y1 && bezier.x2 === bezier.y2)) return progress
  return bezierPosition(bezier, progress)
}

function mixColor(from: Color, to: Color, progress: number): Color {
  const mix = (a: number, b: number) => a + (b - a) * progress
  return { r: mix(from.r, to.r), g: mix(from.g, to.g), b: mix(from.b, to.b), a: mix(from.a, to.a) }
}

/** The value `progress` of the way from one keyframe's value to the next's. */
export function mixKeyframeValues(
  from: KeyframeValue,
  to: KeyframeValue,
  progress: number
): KeyframeValue {
  if (from.type === 'FLOAT' && to.type === 'FLOAT')
    return { type: 'FLOAT', value: from.value + (to.value - from.value) * progress }
  if (from.type === 'COLOR' && to.type === 'COLOR')
    return { type: 'COLOR', value: mixColor(from.value, to.value, progress) }
  if (from.type === 'VECTOR' && to.type === 'VECTOR')
    return {
      type: 'VECTOR',
      value: {
        x: from.value.x + (to.value.x - from.value.x) * progress,
        y: from.value.y + (to.value.y - from.value.y) * progress
      }
    }
  // A switch, or values of different kinds, changes when the segment ends.
  return progress >= 1 ? to : from
}

/** A keyframe's easing, following its EASING variable while the variable gives one. */
function keyframeEasing(graph: SceneGraph | undefined, nodeId: string, keyframe: Keyframe): Easing {
  if (!graph) return keyframe.easing
  const variable = liveVariable(graph, keyframe.easingVariableId, 'EASING')
  const value = variable && graph.resolveVariableForNode(nodeId, variable.id)
  return isEasing(value) ? value : keyframe.easing
}

/**
 * A track's own value at `time` seconds: the first keyframe's before it, the last one's after it,
 * and between two keyframes the way along by the later one's easing. Null for a track without
 * keyframes.
 */
export function trackValueAt(
  track: KeyframeTrack,
  time: number,
  easingOf: (keyframe: Keyframe) => Easing = (keyframe) => keyframe.easing
): KeyframeValue | null {
  const { keyframes } = track
  const first = keyframes.at(0)
  if (!first) return null
  if (time <= first.time) return first.value
  for (let index = 1; index < keyframes.length; index++) {
    const to = keyframes[index]
    if (time >= to.time) continue
    const from = keyframes[index - 1]
    const progress = segmentProgress(easingOf(to), time - from.time, to.time - from.time)
    return mixKeyframeValues(from.value, to.value, progress)
  }
  return keyframes[keyframes.length - 1].value
}

/** Applies a track's operation: its value replaces, adds to, or multiplies the field's own. */
export function applyKeyframeOperation(
  track: KeyframeTrack,
  base: KeyframeValue,
  value: KeyframeValue
): KeyframeValue {
  if (track.operation === 'SET') return value
  const combine = (a: number, b: number) => (track.operation === 'OFFSET' ? a + b : a * b)
  if (base.type === 'FLOAT' && value.type === 'FLOAT')
    return { type: 'FLOAT', value: combine(base.value, value.value) }
  if (base.type === 'VECTOR' && value.type === 'VECTOR')
    return {
      type: 'VECTOR',
      value: { x: combine(base.value.x, value.value.x), y: combine(base.value.y, value.value.y) }
    }
  return value
}

function paintBase(node: SceneNode, target: Extract<MotionTarget, { kind: 'paint' }>) {
  const paint = node[target.list].at(target.index)
  if (!paint) return null
  if (target.field === 'color') return { type: 'COLOR', value: { ...paint.color } } as const
  return { type: 'FLOAT', value: paint.opacity } as const
}

function effectBase(node: SceneNode, target: Extract<MotionTarget, { kind: 'effect' }>) {
  const effect = node.effects.at(target.index)
  const value = effect && effectFieldValue(effect, target.field)
  if (value === undefined) return null
  return typeof value === 'number'
    ? ({ type: 'FLOAT', value } as const)
    : ({ type: 'COLOR', value } as const)
}

/**
 * The value a track's field has when nothing animates it: the layer's own, or a motion field's
 * rest. Null for a field the layer does not have, such as a paint past its last.
 */
export function motionBaseValue(node: SceneNode, target: MotionTarget): KeyframeValue | null {
  if (target.kind === 'node') {
    const { field } = target
    const value = field === 'counterAxisSpacing' ? counterAxisSpacingOf(node) : node[field]
    return { type: 'FLOAT', value }
  }
  if (target.kind === 'motion') return motionFieldRest(target.field)
  if (target.kind === 'paint') return paintBase(node, target)
  return effectBase(node, target)
}

/** A layer's animated fields at `time`: each track's value applied to the field's own, by address. */
export function layerMotionAt(
  node: SceneNode,
  time: number,
  graph?: SceneGraph
): Map<string, KeyframeValue> {
  const values = new Map<string, KeyframeValue>()
  const easingOf = (keyframe: Keyframe) => keyframeEasing(graph, node.id, keyframe)
  // Each track works on what the tracks before it on the field left, from the field's own value.
  for (const [address, track] of layerTracks(node)) {
    const target = motionTarget(address)
    const base = values.get(address) ?? (target && motionBaseValue(node, target))
    const value = trackValueAt(track, time, easingOf)
    if (base && value) values.set(address, applyKeyframeOperation(track, base, value))
  }
  return values
}

/** The layers under `rootId` (itself included) that have tracks, and their fields at `time`. */
export function motionAt(
  graph: SceneGraph,
  rootId: string,
  time: number
): Map<string, Map<string, KeyframeValue>> {
  const layers = new Map<string, Map<string, KeyframeValue>>()
  const visit = (id: string) => {
    const node = graph.getNode(id)
    if (!node) return
    if (Object.keys(node.keyframeTracks).length > 0 || node.motionPresets.length > 0)
      layers.set(id, layerMotionAt(node, time, graph))
    for (const child of node.childIds) visit(child)
  }
  visit(rootId)
  return layers
}

/** When a layer's last keyframe plays, in seconds; 0 for a layer without keyframes. */
export function layerMotionEnd(node: SceneNode): number {
  let end = 0
  for (const [, track] of layerTracks(node)) end = Math.max(end, track.keyframes.at(-1)?.time ?? 0)
  return end
}
