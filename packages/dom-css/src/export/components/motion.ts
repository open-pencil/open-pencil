import type { LayerMotion } from '#dom-css/types'
import { camelCase } from 'es-toolkit/string'

import { es } from '@open-pencil/emit'

import { claimName } from '../storybook/names'

/** The props a Motion element plays a layer's motion with, as expressions. */
export interface MotionProps {
  /** Each value's keyframes, played as the element mounts, when the timeline starts by itself. */
  animate?: es.SyntaxNode
  /** Each value at the timeline's start, where a timeline that waits to be started stays. */
  initial?: es.SyntaxNode
  /** Each value's timing: the timeline's duration, when each keyframe is reached, its easing. */
  transition: es.SyntaxNode
  /** The layer's own turn, which Motion's transform would otherwise replace. */
  style?: es.SyntaxNode
}

/**
 * A layer's motion as a Motion element's props: every value's keyframes in `animate` on the
 * frame's timeline, starting over with it when it loops, or, for a timeline that waits to be
 * started, its start in `initial`, as CSS export leaves it paused.
 */
export function motionProps(motion: LayerMotion): MotionProps {
  const entries = Object.entries(motion.values)
  const transition = es.object(
    entries.map(([name, value]) => [
      name,
      es.object([
        ['duration', es.number(motion.duration)],
        ['times', es.json(value.times)],
        [
          'ease',
          es.array(
            value.ease.map((ease) =>
              typeof ease === 'object' && 'function' in ease
                ? es.parseExpression(ease.function)
                : es.json(ease)
            )
          )
        ],
        ...(motion.loop ? [['repeat', es.identifier('Infinity')] as const] : [])
      ])
    ])
  )
  const played = motion.autoplay
    ? { animate: es.object(entries.map(([name, value]) => [name, es.json(value.keyframes)])) }
    : {
        initial: es.object(entries.map(([name, value]) => [name, es.json(value.keyframes[0] ?? 0)]))
      }
  const turned = motion.rotate !== 0 && !Object.hasOwn(motion.values, 'rotate')
  return {
    ...played,
    transition,
    ...(turned && { style: es.object([['rotate', es.number(motion.rotate)]]) })
  }
}

/**
 * A layer's motion as a constant beside the markup, which its Motion element takes whole:
 * `const cardMotion = { animate: …, transition: … } satisfies HTMLMotionProps<'div'>`. The type
 * reads the keyframes and easings as the library takes them; the markup stays the design's.
 */
export function motionDeclaration(
  motion: LayerMotion,
  className: string,
  type: string,
  taken: Set<string>
): { name: string; declaration: es.SyntaxNode; styled: boolean } {
  const name = claimName(`${camelCase(className) || 'layer'}Motion`, taken)
  const props = motionProps(motion)
  const entries = (['animate', 'initial', 'transition', 'style'] as const).flatMap((key) => {
    const value = props[key]
    return value ? [[key, value] as const] : []
  })
  return {
    name,
    styled: props.style !== undefined,
    declaration: {
      type: 'VariableDeclaration',
      kind: 'const',
      declarations: [
        {
          type: 'VariableDeclarator',
          id: es.identifier(name),
          init: {
            type: 'TSSatisfiesExpression',
            expression: es.object(entries),
            typeAnnotation: es.parseType(type)
          }
        }
      ]
    }
  }
}
