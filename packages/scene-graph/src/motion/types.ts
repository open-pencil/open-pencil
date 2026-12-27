import type { Color, Vector } from '../primitives'
import type { Easing, VectorNetwork } from '../types'

/**
 * A keyframe's value: a number, a color, a pair of numbers (a 2D translation or scale), a
 * switch, or the shape of a path.
 */
export type KeyframeValue =
  | { type: 'FLOAT'; value: number }
  | { type: 'COLOR'; value: Color }
  | { type: 'VECTOR'; value: Vector }
  | { type: 'BOOLEAN'; value: boolean }
  | { type: 'PATH'; value: VectorNetwork }

/**
 * A value a track reaches at a moment of its timeline. The easing shapes the segment that arrives
 * here from the keyframe before, as Figma's does; the first keyframe's easing shapes nothing. It
 * may follow an EASING variable, keeping its own value beside it for when the variable is gone.
 */
export interface Keyframe {
  /** Seconds from the start of the timeline. */
  time: number
  value: KeyframeValue
  easing: Easing
  easingVariableId?: string
}

/**
 * How a track's values meet the field's own: `SET` replaces it, `OFFSET` adds to it, and `SCALE`
 * multiplies it.
 */
export type KeyframeOperation = 'SET' | 'OFFSET' | 'SCALE'

/** The keyframes that animate one field of a layer, in time order. */
export interface KeyframeTrack {
  operation: KeyframeOperation
  keyframes: Keyframe[]
}

/**
 * How a frame's timeline plays: its length in seconds, whether it starts by itself when shown,
 * whether it starts over when it ends, and whether its media is silent.
 */
export interface MotionTimeline {
  duration: number
  autoplay: boolean
  loop: boolean
  muted: boolean
}
