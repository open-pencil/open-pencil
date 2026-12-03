import type { LayerMotion } from '#dom-css/types'

import { es } from '@open-pencil/emit'

/** The props a Motion element plays a layer's motion with, as expressions. */
export interface MotionProps {
  /** Each value's keyframes. */
  animate: es.SyntaxNode
  /** Each value's timing: the timeline's duration, when each keyframe is reached, its easing. */
  transition: es.SyntaxNode
  /** The layer's own turn, which Motion's transform would otherwise replace. */
  style?: es.SyntaxNode
}

/**
 * A layer's motion as a Motion element's `animate`, `transition`, and `style`: every value on
 * the frame's timeline, starting over with it when it loops.
 */
export function motionProps(motion: LayerMotion): MotionProps {
  const entries = Object.entries(motion.values)
  const animate = es.object(entries.map(([name, value]) => [name, es.json(value.keyframes)]))
  const transition = es.object(
    entries.map(([name, value]) => [
      name,
      es.object([
        ['duration', es.number(motion.duration)],
        ['times', es.json(value.times)],
        ['ease', es.json(value.ease)],
        ...(motion.loop ? [['repeat', es.identifier('Infinity')] as const] : [])
      ])
    ])
  )
  const turned = motion.rotate !== 0 && !Object.hasOwn(motion.values, 'rotate')
  return {
    animate,
    transition,
    ...(turned && { style: es.object([['rotate', es.number(motion.rotate)]]) })
  }
}
