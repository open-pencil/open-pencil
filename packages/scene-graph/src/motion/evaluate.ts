import type { SceneGraph } from '../graph'
import { counterAxisSpacingOf } from '../layout/spacing'
import type { Color } from '../primitives'
import type { Easing, SceneNode } from '../types'
import { isEasing } from '../variables/easing'
import { liveVariable } from '../variables/motion'
import { effectFieldValue } from './effects'
import { motionFieldRest, motionTarget, type MotionTarget } from './fields'
import { layerTracks, staggerEnd } from './presets'
import { segmentProgress } from './segment'
import { mixShapes } from './shape'
import type { Keyframe, KeyframeTrack, KeyframeValue } from './types'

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
  if (from.type === 'PATH' && to.type === 'PATH') {
    const shape = mixShapes(from.value, to.value, progress)
    if (shape) return { type: 'PATH', value: shape }
  }
  // A switch, values of different kinds, or shapes of different points change when the segment
  // ends.
  return progress >= 1 ? to : from
}

/** A keyframe's easing, following its EASING variable while the variable gives one. */
export function keyframeEasing(
  graph: SceneGraph | undefined,
  nodeId: string,
  keyframe: Keyframe
): Easing {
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
  if (target.kind === 'shape')
    return node.vectorNetwork ? { type: 'PATH', value: node.vectorNetwork } : null
  if (target.kind === 'node') {
    const { field } = target
    const value = field === 'counterAxisSpacing' ? counterAxisSpacingOf(node) : node[field]
    return { type: 'FLOAT', value }
  }
  if (target.kind === 'motion') return motionFieldRest(target.field)
  if (target.kind === 'paint') return paintBase(node, target)
  return effectBase(node, target)
}

/**
 * The layer's fields after `tracks` at `time`, by address. Each track works on what the tracks
 * before it on the field left, from the field's own value.
 */
export function tracksAt(
  node: SceneNode,
  tracks: Iterable<readonly [address: string, track: KeyframeTrack]>,
  time: number,
  easingOf: (keyframe: Keyframe) => Easing
): Map<string, KeyframeValue> {
  const values = new Map<string, KeyframeValue>()
  for (const [address, track] of tracks) {
    const target = motionTarget(address)
    const base = values.get(address) ?? (target && motionBaseValue(node, target))
    const value = trackValueAt(track, time, easingOf)
    if (base && value) values.set(address, applyKeyframeOperation(track, base, value))
  }
  return values
}

/** A layer's animated fields at `time`: each track's value applied to the field's own, by address. */
export function layerMotionAt(
  node: SceneNode,
  time: number,
  graph?: SceneGraph
): Map<string, KeyframeValue> {
  return tracksAt(node, layerTracks(node), time, (keyframe) =>
    keyframeEasing(graph, node.id, keyframe)
  )
}

/** The layers under `rootId`, itself included, that have tracks or presets, in tree order. */
export function motionLayerIds(graph: SceneGraph, rootId: string): string[] {
  const ids: string[] = []
  const visit = (id: string) => {
    const node = graph.getNode(id)
    if (!node) return
    if (Object.keys(node.keyframeTracks).length > 0 || node.motionPresets.length > 0) ids.push(id)
    for (const child of node.childIds) visit(child)
  }
  visit(rootId)
  return ids
}

/** The layers under `rootId` (itself included) that have tracks, and their fields at `time`. */
export function motionAt(
  graph: SceneGraph,
  rootId: string,
  time: number
): Map<string, Map<string, KeyframeValue>> {
  const layers = new Map<string, Map<string, KeyframeValue>>()
  for (const id of motionLayerIds(graph, rootId)) {
    const node = graph.getNode(id)
    if (node) layers.set(id, layerMotionAt(node, time, graph))
  }
  return layers
}

/** When a layer's last keyframe plays, in seconds; 0 for a layer without keyframes. */
export function layerMotionEnd(node: SceneNode): number {
  let end = 0
  for (const [, track] of layerTracks(node)) end = Math.max(end, track.keyframes.at(-1)?.time ?? 0)
  for (const preset of node.motionPresets)
    if (preset.kind === 'text_stagger') end = Math.max(end, staggerEnd(preset))
  return end
}
