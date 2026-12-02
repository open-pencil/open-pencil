import { clamp } from 'es-toolkit'

import type { Easing, SceneNode } from '../types'
import { layerTracks } from './presets'
import { numberOf, type MotionPreset } from './presets/settings'
import { defaultKeyframeEasing } from './timeline'
import type { Keyframe, KeyframeOperation, KeyframeTrack, KeyframeValue } from './types'

/** Frames a second the timeline steps by. */
export const TIMELINE_FPS = 60
/** Within half a frame of the playhead counts as at it. */
export const AT_PLAYHEAD = 1 / (TIMELINE_FPS * 2)

/** The least time between two keyframes of a track, so dragging one never lands on another. */
export const KEYFRAME_GAP = 1 / 1000

/**
 * A track with keyframe `index` moved to `time`, kept between its neighbours, as a drag on the
 * timeline retimes it without changing the order of the track's keyframes.
 */
export function retimeKeyframe(track: KeyframeTrack, index: number, time: number): KeyframeTrack {
  const keyframes = track.keyframes
  const keyframe = keyframes.at(index)
  if (!keyframe) return track
  const previous = index > 0 ? keyframes[index - 1] : undefined
  const next = keyframes.at(index + 1)
  const min = previous ? previous.time + KEYFRAME_GAP : 0
  const max = next ? next.time - KEYFRAME_GAP : Infinity
  // Neighbours closer than the gap leave it no room to move: it stays where it is.
  if (max < min) return track
  const at = clamp(time, min, max)
  return {
    ...track,
    keyframes: keyframes.map((each, i) => (i === index ? { ...each, time: at } : each))
  }
}

/**
 * The keyframe at the playhead, give or take half a frame, or -1: the nearest, so a keyframe
 * exactly there wins over one dragged to within half a frame of it.
 */
export function keyframeIndexAt(
  keyframes: readonly Keyframe[],
  time: number,
  tolerance = AT_PLAYHEAD
): number {
  let nearest = -1
  let distance = tolerance
  for (const [index, keyframe] of keyframes.entries()) {
    const off = Math.abs(keyframe.time - time)
    if (off > distance || (nearest !== -1 && off === distance)) continue
    nearest = index
    distance = off
  }
  return nearest
}

/** A track without keyframe `index`, or null once it has none left. */
export function removeKeyframe(track: KeyframeTrack, index: number): KeyframeTrack | null {
  const keyframes = track.keyframes.toSpliced(index, 1)
  return keyframes.length > 0 ? { ...track, keyframes } : null
}

/** When the layer's last keyframe before `time` plays, on any of its fields; null for none. */
export function keyframeTimeBefore(
  node: SceneNode,
  time: number,
  tolerance: number
): number | null {
  let latest: number | null = null
  for (const [, track] of layerTracks(node))
    for (const keyframe of track.keyframes)
      if (keyframe.time < time - tolerance && (latest === null || keyframe.time > latest))
        latest = keyframe.time
  return latest
}

/**
 * A field keyed to `value` at `time`, as editing it with the playhead there keys it in Figma: a
 * keyframe within `tolerance` of the playhead takes the value, otherwise a new one is added. A
 * field with no track yet keeps the value it had at the layer's last keyframe before, `from`, or
 * at the start, so it moves from there to the new value.
 */
export function keyField(options: {
  track: KeyframeTrack | undefined
  operation: KeyframeOperation
  time: number
  value: KeyframeValue
  /** The field's value before the edit, where a new track starts from. */
  from: KeyframeValue
  /** When the new track starts: the layer's keyframe before the playhead, or the start. */
  start: number | null
  tolerance: number
  /** The easing new keyframes take: Figma's symmetric curve unless given. */
  easing?: Easing
}): KeyframeTrack {
  const { track, operation, time, value, from, start, tolerance } = options
  const easing = options.easing ?? defaultKeyframeEasing()
  const added = (at: number, v: KeyframeValue): Keyframe => ({ time: at, value: v, easing })
  if (!track || track.keyframes.length === 0) {
    const begin = start ?? 0
    const keyframes =
      time - begin > tolerance ? [added(begin, from), added(time, value)] : [added(time, value)]
    return { operation, keyframes }
  }
  const at = keyframeIndexAt(track.keyframes, time, tolerance)
  if (at !== -1)
    return {
      ...track,
      keyframes: track.keyframes.map((keyframe, i) =>
        i === at ? { ...keyframe, value } : keyframe
      )
    }
  return {
    ...track,
    keyframes: [...track.keyframes, added(time, value)].toSorted((a, b) => a.time - b.time)
  }
}

/**
 * A preset moved to start at `offset`, within the timeline: never before its start, and never so
 * late that it plays past `limit`, its end, where playback stops.
 */
export function movePreset(preset: MotionPreset, offset: number, limit = Infinity): MotionPreset {
  const length = numberOf(preset, 'duration')
  return { ...preset, offset: clamp(offset, 0, Math.max(0, limit - length)) }
}

/**
 * A preset trimmed to play from `start` to `end`, at least `minimum` long and within the
 * timeline: from its start to `limit`, its end, where playback stops.
 */
export function trimPreset(
  preset: MotionPreset,
  start: number,
  end: number,
  minimum: number,
  limit = Infinity
): MotionPreset {
  const last = Math.min(end, limit)
  // Never before the timeline's start, even when the end leaves less than the least length.
  const offset = clamp(start, 0, Math.max(0, last - minimum))
  return {
    ...preset,
    offset,
    settings: { ...preset.settings, duration: Math.max(minimum, last - offset) }
  }
}
