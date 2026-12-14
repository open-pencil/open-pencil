import { uniq } from 'es-toolkit/array'

import type { Easing } from '@open-pencil/scene-graph'
import { segmentProgress } from '@open-pencil/scene-graph/motion'
import type { Keyframe, KeyframeTrack, KeyframeValue } from '@open-pencil/scene-graph/motion'
import { easingPreset } from '@open-pencil/scene-graph/variables'

import type { Key, Property, Tangent } from './read'

/** When a frame of the composition plays on the imported frame's timeline, in seconds. */
export type TimeOf = (frame: number) => number

/** A tangent's coordinate for dimension `dimension`, as one for all or one for each. */
function along(value: number | number[], dimension: number): number {
  return typeof value === 'number' ? value : (value.at(dimension) ?? value.at(0) ?? 0)
}

/**
 * How the stretch after `key` eases, along `dimension`: held, a curve its tangents give, or
 * straight when it has none. Lottie keeps the curve on the keyframe a stretch leaves.
 */
export function stretchEasing(key: Key, dimension: number): Easing {
  if (key.hold) return easingPreset('HOLD')
  if (!key.out || !key.in) return easingPreset('LINEAR')
  const tangent = (point: Tangent) => ({
    x: Math.min(1, Math.max(0, along(point.x, dimension))),
    y: along(point.y, dimension)
  })
  const out = tangent(key.out)
  const into = tangent(key.in)
  return { easing: 'CUSTOM_CUBIC', bezier: { x1: out.x, y1: out.y, x2: into.x, y2: into.y } }
}

/**
 * A Motion track from a property's keyframes along `dimension`, each value turned by `value`:
 * every keyframe at its time, eased as the stretch that arrives at it is, which Motion keeps on
 * the keyframe a stretch reaches. Null for a property that does not change, or a keyframe whose
 * value cannot be read.
 */
export function trackOf(
  property: Property | null,
  timeOf: TimeOf,
  value: (raw: unknown) => KeyframeValue | null,
  dimension = 0
): KeyframeTrack | null {
  if (!property?.animated) return null
  const keyframes: Keyframe[] = []
  for (const [index, key] of property.keys.entries()) {
    const reached = value(key.value)
    if (!reached) return null
    const before = index > 0 ? property.keys[index - 1] : undefined
    keyframes.push({
      time: timeOf(key.frame),
      value: reached,
      easing: before ? stretchEasing(before, dimension) : easingPreset('LINEAR')
    })
  }
  return { operation: 'SET', keyframes }
}

/** A number as a keyframe value. */
export const float = (value: number): KeyframeValue => ({ type: 'FLOAT', value })

/**
 * A property's value along `dimension` at `frame`, read by `read`, eased between its keyframes
 * as Lottie eases it: what Motion needs when two properties make one track.
 */
/**
 * The index of the keyframe whose stretch holds `frame`: the last at or before it, found by
 * halves, as a long property is read at many frames. -1 before the first keyframe.
 */
export function stretchIndex(keys: readonly Key[], frame: number): number {
  let low = 0
  let high = keys.length - 1
  let found = -1
  while (low <= high) {
    const middle = (low + high) >> 1
    if (keys[middle].frame <= frame) {
      found = middle
      low = middle + 1
    } else high = middle - 1
  }
  return found
}

export function valueAt(
  property: Property,
  frame: number,
  read: (raw: unknown) => number | null,
  dimension = 0
): number {
  if (!property.animated) return read(property.value) ?? 0
  const keys = property.keys
  const first = keys[0]
  if (frame <= first.frame) return read(first.value) ?? 0
  const index = stretchIndex(keys, frame)
  const key = keys[index]
  if (index + 1 >= keys.length) return read(key.value) ?? 0
  const next = keys[index + 1]
  const from = read(key.value) ?? 0
  const to = read(next.value) ?? 0
  const share = segmentProgress(
    stretchEasing(key, dimension),
    frame - key.frame,
    next.frame - key.frame
  )
  return from + (to - from) * share
}

/** How many samples a second a track two properties make is drawn by, joined straight. */
const COMBINED_SAMPLES_PER_SECOND = 30

/**
 * A track of `value` over `frames` of the composition, sampled and joined straight: what Motion
 * plays where one track must follow two properties that change at their own times.
 */
export function sampledTrack(
  frames: { start: number; end: number; rate: number },
  timeOf: TimeOf,
  value: (frame: number) => number,
  jumps: readonly number[] = []
): KeyframeTrack {
  const steps = Math.min(
    MAX_COMBINED_SAMPLES,
    Math.max(
      1,
      Math.ceil(((frames.end - frames.start) / frames.rate) * COMBINED_SAMPLES_PER_SECOND)
    )
  )
  const sampled = Array.from(
    { length: steps + 1 },
    (_, step) => frames.start + ((frames.end - frames.start) * step) / steps
  )
  // A held value jumps at the next keyframe: it is sampled just before, and holds until then.
  const inside = jumps.filter((frame) => frame > frames.start && frame <= frames.end)
  const before = inside.map((frame) => frame - JUMP_FRAMES)
  const at = uniq([...sampled, ...before, ...inside]).toSorted((a, b) => a - b)
  const jumping = new Set(inside)
  const keyframes: Keyframe[] = at.map((frame) => ({
    time: timeOf(frame),
    value: float(value(frame)),
    easing: easingPreset(jumping.has(frame) ? 'HOLD' : 'LINEAR')
  }))
  return { operation: 'SET', keyframes }
}

/** The frames where a property's held values jump: each keyframe after one that holds. */
export function holdEnds(property: Property): number[] {
  if (!property.animated) return []
  return property.keys.flatMap((key, index) =>
    key.hold && index + 1 < property.keys.length ? [property.keys[index + 1].frame] : []
  )
}

/** How soon before a jump, in frames, a sampled track takes the held value last. */
const JUMP_FRAMES = 1e-3

/** The most samples one combined track takes, however long its keyframes run. */
const MAX_COMBINED_SAMPLES = 1200
