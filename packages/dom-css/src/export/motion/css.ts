import type { DesignStyleDeclaration } from '#dom-css/types'

import type { Easing, SceneNode } from '@open-pencil/scene-graph'
import { isTurnMotionField } from '@open-pencil/scene-graph/motion'
import type {
  AnimatedLayer,
  Keyframe,
  MotionTarget,
  MotionTimeline
} from '@open-pencil/scene-graph/motion'

import { centredTransform } from '../turn'
import { layerAnimationPlan, type AnimationTarget, type StyleOf } from './plan'

/** The CSS timing function of the stretch that arrives at `keyframe`. */
export type EasingCSSOf = (keyframe: Keyframe) => string

/** A layer's animation as CSS: its `animation` value and the `@keyframes` rules it names. */
export interface LayerAnimationCSS {
  animation: string
  keyframes: string[]
}

const round = (value: number, places = 4) => Number(value.toFixed(places))

/**
 * A trim as dashes over a path of length 1: the part from `start` to `end`, or, with a start past
 * the end, from the start to the path's end and on from its beginning to the end, as Figma draws
 * it. Four lengths either way, so CSS eases one into the other.
 */
function trimDashes(start: number, end: number): string {
  const s = round(Math.min(1, Math.max(0, start)))
  const e = round(Math.min(1, Math.max(0, end)))
  const dashes = s <= e ? [0, s, round(e - s), round(1 - e)] : [e, round(s - e), round(1 - s), 0]
  return dashes.join(' ')
}

/**
 * Whether a trim's dashes ease from one moment to the other as the trim does: not when its start
 * passes its end, which changes which dashes draw it.
 */
export function trimContinuous(from: AnimatedLayer, to: AnimatedLayer): boolean {
  return !from.trim || !to.trim || from.trim.start <= from.trim.end === to.trim.start <= to.trim.end
}

/**
 * CSS's own transform properties: a move as `translate`, a turn as `rotate`, a scale as
 * `scale`, which CSS applies over the layer's own `transform`, as the canvas does. A turn in space is the layer's `transform`, whose functions ease
 * one by one, and a frame's perspective its own property. CSS eases every curve, a spring as
 * `linear()`.
 */
export const CSS_ANIMATION: AnimationTarget = {
  properties(field) {
    if (field.startsWith('translation') && field !== 'translationZ') return ['translate']
    if (field === 'rotation') return ['rotate']
    if (isTurnMotionField(field)) return ['transform']
    if (field === 'perspective') return ['perspective']
    if (field === 'scale' || field === 'scaleX' || field === 'scaleY') return ['scale']
    // A trim draws part of each stroked path, whose length the export sets to 1.
    if (field === 'trimStart' || field === 'trimEnd') return ['stroke-dasharray']
    return []
  },
  transform(node, { fields, transform: { x, y, rotation, scaleX, scaleY }, trim }) {
    return {
      ...(fields.transform3d && { transform: centredTransform({ ...node, ...fields }, true) }),
      translate: `${round(x)}px ${round(y)}px`,
      rotate: `${round(rotation)}deg`,
      scale: `${round(scaleX)} ${round(scaleY)}`,
      'stroke-dasharray': trimDashes(trim?.start ?? 0, trim?.end ?? 1)
    }
  },
  eases: () => true,
  continuous: trimContinuous
}

function keyframesRule(
  name: string,
  rules: { offset: number; declarations: DesignStyleDeclaration; easing?: string }[]
): string {
  const body = rules
    .map(({ offset, declarations, easing }) => {
      const lines = Object.entries(declarations).map(([property, value]) => `${property}: ${value}`)
      if (easing) lines.push(`animation-timing-function: ${easing}`)
      return `${round(offset * 100, 3)}% { ${lines.join('; ')} }`
    })
    .join(' ')
  return `@keyframes ${name} { ${body} }`
}

/**
 * A layer's motion as CSS animations over its frame's timeline, one `@keyframes` for each group
 * of tracks writing a property in common. Null for a layer CSS cannot animate.
 */
export function layerAnimationCSS(options: {
  node: SceneNode
  timeline: MotionTimeline
  name: string
  styleOf: StyleOf
  easingOf: EasingCSSOf
  /** A keyframe's easing as the timeline plays it, following its Easing variable. */
  resolveEasing?: (keyframe: Keyframe) => Easing
  plays?: (target: MotionTarget) => boolean
}): LayerAnimationCSS | null {
  const { node, timeline, name, styleOf, easingOf } = options
  const { duration } = timeline
  const groups = layerAnimationPlan({
    node,
    duration,
    styleOf,
    target: CSS_ANIMATION,
    easingOf: options.resolveEasing,
    plays: options.plays
  })
  if (groups.length === 0) return null
  const animations: string[] = []
  const keyframes: string[] = []
  for (const [index, group] of groups.entries()) {
    const groupName = groups.length === 1 ? name : `${name}-${index + 1}`
    const rules = group.stops.map(({ time, values, easing }) => ({
      offset: time / duration,
      declarations: Object.fromEntries(
        Object.entries(values).map(([property, value]) => [property, String(value)])
      ),
      ...(easing && { easing: easingOf(easing) })
    }))
    keyframes.push(keyframesRule(groupName, rules))
    const iterations = timeline.loop ? 'infinite' : '1'
    const paused = timeline.autoplay ? '' : ' paused'
    animations.push(`${groupName} ${round(duration, 3)}s linear ${iterations} both${paused}`)
  }
  return { animation: animations.join(', '), keyframes }
}
