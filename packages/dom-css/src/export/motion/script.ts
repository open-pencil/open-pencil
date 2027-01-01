import type { LayerMotion, MotionEase } from '#dom-css/types'
import { compact } from 'es-toolkit/array'
import { camelCase } from 'es-toolkit/string'

import type { Easing, SceneNode } from '@open-pencil/scene-graph'
import {
  layerTracks,
  motionTarget,
  segmentSpring,
  TURN_MOTION_FIELDS
} from '@open-pencil/scene-graph/motion'
import type { Keyframe, MotionTarget, MotionTimeline } from '@open-pencil/scene-graph/motion'
import { isTilted } from '@open-pencil/scene-graph/transform3d'
import { easingBezier } from '@open-pencil/scene-graph/variables'

import { ownTurn, centredTransform } from '../turn'
import { CSS_ANIMATION, trimContinuous } from './css'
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
    // A trim is the dashes a drawing's stroked shapes take, as in CSS.
    if (field === 'perspective') return ['perspective']
    if (field === 'trimStart' || field === 'trimEnd') return ['stroke-dasharray']
    return []
  },
  transform(node, layer) {
    const { x, y, rotation, scaleX, scaleY } = layer.transform
    return {
      x: round(x),
      y: round(y),
      rotate: round(ownTurn(node) + rotation),
      scaleX: round(scaleX),
      scaleY: round(scaleY),
      'stroke-dasharray': CSS_ANIMATION.transform(node, layer)['stroke-dasharray'] ?? 'none'
    }
  },
  // A spring between keyframes is an easing function, which the plan need not sample.
  eases: () => true,
  continuous: trimContinuous
}

/**
 * A layer's place, turn, and scale as one `transform`, for a layer the Motion library's own values
 * would draw otherwise (`takesOneTransform`).
 */
const TRANSFORM_ANIMATION: AnimationTarget = {
  ...MOTION_ANIMATION,
  properties(field) {
    if (field === 'perspective' || field.startsWith('trim')) return CSS_ANIMATION.properties(field)
    return ['transform']
  },
  transform(node, layer) {
    const values = CSS_ANIMATION.transform(node, layer)
    const { x, y } = layer.transform
    const scale = String(values.scale).replace(' ', ', ')
    return {
      transform: compact([
        `translate(${round(x)}px, ${round(y)}px) rotate(${values.rotate}) scale(${scale})`,
        centredTransform({ ...node, ...layer.fields }, true)
      ]).join(' '),
      'stroke-dasharray': values['stroke-dasharray'] ?? 'none'
    }
  }
}

/**
 * Whether the Motion library's own values would draw a layer otherwise. It writes them as the whole
 * of its `transform`, leaving out how the layer is mirrored, leant, or turned in space, and scales
 * it after it turns, where the canvas scales it before.
 */
function takesOneTransform(node: SceneNode): boolean {
  if (node.flipX || node.flipY || node.skew !== 0 || isTilted(node)) return true
  const moved = new Set(
    layerTracks(node).flatMap(([address]) => {
      const target = motionTarget(address)
      return target?.kind === 'motion' ? target.field : []
    })
  )
  const scales = moved.has('scale') || moved.has('scaleX') || moved.has('scaleY')
  return TURN_MOTION_FIELDS.some((field) => moved.has(field)) || (scales && moved.has('rotation'))
}

/** A share of the timeline a hold waits before it jumps, so the jump reads as one. */
const HOLD = 1e-4

/**
 * How Motion eases a stretch of `seconds` by `easing`: by its curve, a spring as the oscillator
 * the stretch fits it into, or straight.
 */
export function motionEase(easing: Easing, seconds: number): MotionEase {
  const spring = segmentSpring(easing, seconds)
  if (spring) return { spring }
  const bezier = easingBezier(easing)
  if (!bezier || easing.easing === 'LINEAR') return 'linear'
  return [bezier.x1, bezier.y1, bezier.x2, bezier.y2].map((value) => round(value)) as MotionEase
}

/** How Motion eases the stretch after `stop` to `next`, as the timeline plays its keyframe. */
function easeOf(
  stop: AnimationStop,
  next: AnimationStop,
  easingOf: (keyframe: Keyframe) => Easing
): MotionEase {
  return stop.easing ? motionEase(easingOf(stop.easing), next.time - stop.time) : 'linear'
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
  const oneTransform = takesOneTransform(node)
  const groups = layerAnimationPlan({
    node,
    duration,
    styleOf,
    target: oneTransform ? TRANSFORM_ANIMATION : MOTION_ANIMATION,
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
        // By the easing the timeline plays, which an Easing variable gives while it lives.
        if (stop.easing && easingOf(stop.easing).easing === 'HOLD') {
          value.ease.push('linear', 'linear')
          value.keyframes.push(motionValue(stop.values[property] ?? 0))
          // Within the stretch however short it is, so the times stay in order.
          const wait = Math.min(HOLD, (next.time - stop.time) / duration / 2)
          value.times.push(round(next.time / duration - wait, 6))
        } else value.ease.push(easeOf(stop, next, easingOf))
      }
      // Motion takes CSS properties camel-cased, and custom properties by their own names.
      values[
        property.includes('-') && !property.startsWith('--') ? camelCase(property) : property
      ] = value
    }
  }
  return {
    duration,
    loop: timeline.loop,
    autoplay: timeline.autoplay,
    values,
    // One `transform` holds the layer's own turn with the rest, in the element's style at rest.
    rotate: oneTransform ? 0 : ownTurn(node)
  }
}
