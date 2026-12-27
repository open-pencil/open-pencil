import type { Easing } from '../types'
import {
  bezierPosition,
  easingBezier,
  easingSpring,
  springBounce,
  settleSpan,
  springPosition
} from '../variables/easing'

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

/**
 * A spring between keyframes as an oscillator over the stretch's own progress, from 0 at its
 * start to 1 at its end: its natural frequency and damping ratio in those units. It eases the
 * stretch exactly as `segmentProgress` does, so an export can write it as a function. Null for an
 * easing that is not a spring.
 */
export function segmentSpring(
  easing: Easing,
  duration: number
): { natural: number; ratio: number } | null {
  const spring = easingSpring(easing)
  if (!spring) return null
  const ratio = 1 - springBounce(spring)
  // Fitted, it settles as the stretch ends: its settling span at a frequency of 1.
  if (ratio > 0) return { natural: settleSpan(ratio), ratio }
  // Undamped, it swings at its own frequency, in the stretch's seconds.
  const mass = spring.mass > 0 ? spring.mass : 1
  return { natural: Math.sqrt(Math.max(0, spring.stiffness) / mass) * duration, ratio: 0 }
}

/**
 * Where a spring stretch is at `progress` through it, from the oscillator `segmentSpring` gives:
 * the same position `segmentProgress` reaches, as a function of progress alone.
 */
export function springStretchPosition(
  spring: { natural: number; ratio: number },
  progress: number
): number {
  if (progress >= 1) return 1
  if (progress <= 0) return 0
  const { natural, ratio } = spring
  return springPosition(
    { stiffness: natural * natural, damping: 2 * ratio * natural, mass: 1 },
    progress
  )
}
