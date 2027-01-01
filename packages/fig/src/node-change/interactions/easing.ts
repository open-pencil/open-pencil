import { EASING_CURVES, type Easing, type EasingCurve } from '@open-pencil/scene-graph'
import { easingPreset } from '@open-pencil/scene-graph/variables'

import { float32Decimal } from '../basics'

function isEasingCurve(name: string): name is EasingCurve {
  return (EASING_CURVES as readonly string[]).includes(name)
}

/**
 * An action's easing: its name and, for a custom curve or spring, the numbers in
 * `easingFunction`: a curve's two control points, a spring's mass, stiffness and damping.
 */
export function easingFromAction(type: string | undefined, saved: readonly number[] = []): Easing {
  const numbers = saved.map(float32Decimal)
  if (type === 'CUSTOM_CUBIC' && numbers.length >= 4) {
    const [x1, y1, x2, y2] = numbers
    return { easing: 'CUSTOM_CUBIC', bezier: { x1, y1, x2, y2 } }
  }
  if (type === 'CUSTOM_SPRING' && numbers.length >= 3) {
    const [mass, stiffness, damping] = numbers
    return { easing: 'CUSTOM_SPRING', spring: { stiffness, damping, mass, type: 'PHYSICAL' } }
  }
  if (type && isEasingCurve(type) && !type.startsWith('CUSTOM_')) return easingPreset(type)
  return easingPreset('OUT_CUBIC')
}

/** The fields an action keeps for an easing, as Figma writes them. */
export function easingActionFields(easing: Easing): {
  easingType: EasingCurve
  easingFunction?: number[]
} {
  const { bezier, spring } = easing
  if (easing.easing === 'CUSTOM_CUBIC' && bezier) {
    return {
      easingType: 'CUSTOM_CUBIC',
      easingFunction: [bezier.x1, bezier.y1, bezier.x2, bezier.y2]
    }
  }
  // Figma writes a spring's starting speed last; OpenPencil's springs start at rest.
  if (easing.easing === 'CUSTOM_SPRING' && spring) {
    return {
      easingType: 'CUSTOM_SPRING',
      easingFunction: [spring.mass, spring.stiffness, spring.damping, 0]
    }
  }
  return { easingType: easing.easing }
}
