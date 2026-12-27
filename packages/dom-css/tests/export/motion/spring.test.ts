import { describe, expect, test } from 'bun:test'

import { springEasing } from '#dom-css/export/components/motion'

import { es } from '@open-pencil/emit'
import type { Easing } from '@open-pencil/scene-graph'
import { segmentProgress, segmentSpring } from '@open-pencil/scene-graph/motion'
import { easingPreset } from '@open-pencil/scene-graph/variables'

/** The generated easing as a function, read as a page would. */
function easing(source: string): (t: number) => number {
  const made: unknown = new Function(`return ${source}`)()
  if (typeof made !== 'function') throw new Error('Expected a function')
  return (t) => Number(made(t))
}

const spring = (stiffness: number, damping: number): Easing => ({
  easing: 'CUSTOM_SPRING',
  spring: { stiffness, damping, mass: 1 }
})

describe('spring easings in Motion export', () => {
  for (const [name, curve] of [
    ['gentle', easingPreset('GENTLE_SPRING')],
    ['bouncy', spring(300, 8)],
    ['critically damped', spring(100, 20)],
    ['over damped', spring(100, 40)],
    ['undamped', spring(100, 0)]
  ] as const) {
    test(`a ${name} spring eases its stretch as the timeline does`, () => {
      const duration = 0.8
      const fitted = segmentSpring(curve, duration)
      if (!fitted) throw new Error('Expected a spring')
      const ease = easing(es.printExpression(springEasing(fitted)))
      for (let step = 0; step <= 20; step++) {
        const progress = step / 20
        expect(ease(progress)).toBeCloseTo(segmentProgress(curve, progress * duration, duration), 4)
      }
    })
  }
})
