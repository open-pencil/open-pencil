import type { LayerMotion } from '#dom-css/types'
import { camelCase } from 'es-toolkit/string'

import { es } from '@open-pencil/emit'

import { claimName } from '../storybook/names'

const binary = (operator: string, left: es.SyntaxNode, right: es.SyntaxNode): es.SyntaxNode => ({
  type: 'BinaryExpression',
  operator,
  left,
  right
})
const math = (name: string, argument: es.SyntaxNode): es.SyntaxNode => ({
  type: 'CallExpression',
  callee: es.member(es.identifier('Math'), name),
  arguments: [argument],
  optional: false
})
const PROGRESS = es.identifier('t')
/** `value * t`, a constant over the stretch's progress. */
const timesProgress = (value: number) => binary('*', es.number(value), PROGRESS)

/**
 * A spring stretch's easing as Motion calls it, `(t) => …` over the stretch's progress: the damped
 * oscillator `segmentSpring` gives, ending on 1 as the timeline's does.
 */
export function springEasing(spring: { natural: number; ratio: number }): es.SyntaxNode {
  const { natural, ratio } = spring
  const one = es.number(1)
  let position: es.SyntaxNode
  if (!(natural > 0)) position = one
  else if (ratio < 1) {
    const damped = natural * Math.sqrt(1 - ratio * ratio)
    const decay = ratio * natural
    const swing = binary(
      '+',
      math('cos', timesProgress(damped)),
      binary('*', es.number(decay / damped), math('sin', timesProgress(damped)))
    )
    position = binary('-', one, binary('*', math('exp', timesProgress(-decay)), swing))
  } else if (ratio === 1) {
    position = binary(
      '-',
      one,
      binary('*', binary('+', one, timesProgress(natural)), math('exp', timesProgress(-natural)))
    )
  } else {
    const spread = natural * Math.sqrt(ratio * ratio - 1)
    const slow = -ratio * natural + spread
    const fast = -ratio * natural - spread
    position = binary(
      '+',
      binary(
        '+',
        one,
        binary('*', es.number(-fast / (fast - slow)), math('exp', timesProgress(slow)))
      ),
      binary('*', es.number(slow / (fast - slow)), math('exp', timesProgress(fast)))
    )
  }
  return {
    type: 'ArrowFunctionExpression',
    params: [PROGRESS],
    expression: true,
    body: {
      type: 'ConditionalExpression',
      test: binary('>=', PROGRESS, one),
      consequent: one,
      alternate: position
    }
  }
}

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
              typeof ease === 'object' && 'spring' in ease
                ? springEasing(ease.spring)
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
