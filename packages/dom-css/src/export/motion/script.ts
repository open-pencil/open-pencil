import type { LayerMotion, MotionEase } from '#dom-css/types'
import { camelCase } from 'es-toolkit/string'

import type { Easing, SceneNode } from '@open-pencil/scene-graph'
import type { Keyframe, MotionTarget, MotionTimeline } from '@open-pencil/scene-graph/motion'
import { segmentSpring } from '@open-pencil/scene-graph/motion'
import { easingBezier } from '@open-pencil/scene-graph/variables'

import { layerAnimationPlan, type AnimationStop, type AnimationTarget, type StyleOf } from './plan'

const round = (value: number, places = 4) => Number(value.toFixed(places))

/** A CSS value as Motion takes it: a plain number as a number, such as an opacity. */
const motionValue = (value: string | number) =>
  typeof value === 'string' && /^-?\d*\.?\d+$/.test(value) ? Number(value) : value

/**
 * The Motion library's own transform values, each animated on its own: `x` and `y` for a move,
 * `rotate` with the layer's own turn, `scaleX` and `scaleY`. Motion eases a stretch by a curve,
 * so a spring between keyframes is sampled.
 */
export const MOTION_ANIMATION: AnimationTarget = {
  properties(field) {
    if (field === 'translation') return ['x', 'y']
    if (field === 'translationX') return ['x']
    if (field === 'translationY') return ['y']
    if (field === 'rotation') return ['rotate']
    if (field === 'scale') return ['scaleX', 'scaleY']
    if (field === 'scaleX' || field === 'scaleY') return [field]
    return []
  },
  transform(node, { transform: { x, y, rotation, scaleX, scaleY } }) {
    return {
      x: round(x),
      y: round(y),
      rotate: round(node.rotation + rotation),
      scaleX: round(scaleX),
      scaleY: round(scaleY)
    }
  },
  // A spring between keyframes is an easing function, which the plan need not sample.
  eases: () => true
}

const figures = (value: number) => Number(value.toPrecision(6))

/**
 * A spring stretch's easing as a function's source: the damped oscillator `segmentSpring` gives,
 * over the stretch's progress, ending on 1 as the timeline's does.
 */
export function springEasingSource(spring: { natural: number; ratio: number }): string {
  const { natural, ratio } = spring
  if (!(natural > 0)) return '() => 1'
  if (ratio < 1) {
    const damped = natural * Math.sqrt(1 - ratio * ratio)
    const decay = ratio * natural
    return `(t) => t >= 1 ? 1 : 1 - Math.exp(${figures(-decay)} * t) * (Math.cos(${figures(damped)} * t) + ${figures(decay / damped)} * Math.sin(${figures(damped)} * t))`
  }
  if (ratio === 1)
    return `(t) => t >= 1 ? 1 : 1 - (1 + ${figures(natural)} * t) * Math.exp(${figures(-natural)} * t)`
  const spread = natural * Math.sqrt(ratio * ratio - 1)
  const slow = -ratio * natural + spread
  const fast = -ratio * natural - spread
  return `(t) => t >= 1 ? 1 : 1 + ${figures(-fast / (fast - slow))} * Math.exp(${figures(slow)} * t) + ${figures(slow / (fast - slow))} * Math.exp(${figures(fast)} * t)`
}

/** A share of the timeline a hold waits before it jumps, so the jump reads as one. */
const HOLD = 1e-4

/**
 * How Motion eases the stretch after `stop` to `next`: by its keyframe's curve as the timeline
 * plays it, a spring as an easing function, or straight.
 */
function easeOf(
  stop: AnimationStop,
  next: AnimationStop,
  easingOf: (keyframe: Keyframe) => Easing
): MotionEase {
  const easing = stop.easing && easingOf(stop.easing)
  const spring = easing && segmentSpring(easing, next.time - stop.time)
  if (spring) return { function: springEasingSource(spring), spring }
  const bezier = easing && easingBezier(easing)
  if (!bezier || easing.easing === 'LINEAR') return 'linear'
  return [bezier.x1, bezier.y1, bezier.x2, bezier.y2].map((value) => round(value)) as MotionEase
}

/**
 * A layer's motion over its frame's timeline as the Motion library plays it, each value with
 * its own keyframes. Null for a layer it cannot animate.
 */
export function layerMotion(options: {
  node: SceneNode
  timeline: MotionTimeline
  styleOf: StyleOf
  /** A keyframe's easing as the timeline plays it, following its Easing variable. */
  easingOf?: (keyframe: Keyframe) => Easing
  plays?: (target: MotionTarget) => boolean
}): LayerMotion | null {
  const { node, timeline, styleOf } = options
  const easingOf = options.easingOf ?? ((keyframe: Keyframe) => keyframe.easing)
  const { duration } = timeline
  const groups = layerAnimationPlan({
    node,
    duration,
    styleOf,
    target: MOTION_ANIMATION,
    easingOf: options.easingOf,
    plays: options.plays
  })
  if (groups.length === 0) return null
  const values: LayerMotion['values'] = {}
  for (const group of groups) {
    for (const property of group.properties) {
      const value: LayerMotion['values'][string] = { keyframes: [], times: [], ease: [] }
      for (const [index, stop] of group.stops.entries()) {
        value.keyframes.push(motionValue(stop.values[property] ?? 0))
        value.times.push(round(stop.time / duration, 6))
        if (index === group.stops.length - 1) continue
        const next = group.stops[index + 1]
        // A hold keeps its value until the next keyframe, then jumps to it.
        if (stop.easing?.easing.easing === 'HOLD') {
          value.ease.push('linear', 'linear')
          value.keyframes.push(motionValue(stop.values[property] ?? 0))
          // Within the stretch however short it is, so the times stay in order.
          const wait = Math.min(HOLD, (next.time - stop.time) / duration / 2)
          value.times.push(round(next.time / duration - wait, 6))
        } else value.ease.push(easeOf(stop, next, easingOf))
      }
      values[property.includes('-') ? camelCase(property) : property] = value
    }
  }
  return {
    duration,
    loop: timeline.loop,
    autoplay: timeline.autoplay,
    values,
    rotate: node.rotation
  }
}
