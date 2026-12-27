import { describe, expect, test } from 'bun:test'

import {
  layerAnimationDirection,
  layerAnimationStyle,
  layerAtRest,
  layerFrameAt,
  SLIDE_TRANSITION_STYLES,
  transitionDirection,
  transitionFrames,
  transitionKind,
  transitionStyle
} from '@open-pencil/scene-graph/slides'
import {
  bezierPosition,
  easingPosition,
  easingPreset,
  easingSeconds,
  easingSpring,
  springPeak
} from '@open-pencil/scene-graph/variables'

describe('slide transitions move slides as Figma does', () => {
  test('Push moves both slides a full width together', () => {
    expect(transitionFrames('PUSH_FROM_RIGHT', 0.5)).toEqual({
      from: { x: -0.5, y: 0, opacity: 1, dim: 0 },
      to: { x: 0.5, y: 0, opacity: 1, dim: 0 },
      above: 'to'
    })
  })

  test('Slide in moves the slide underneath a quarter of the way and darkens it to half', () => {
    const { from, to } = transitionFrames('SLIDE_FROM_RIGHT', 1)
    expect(from).toEqual({ x: -0.25, y: 0, opacity: 1, dim: 0.5 })
    expect(to.x).toBe(0)
  })

  test('the out styles move the way Figma plays them, mirrored from their names', () => {
    // SLIDE_OUT_TO_LEFT shows → in Figma's panel and moves the slide left behind to the right.
    expect(transitionFrames('SLIDE_OUT_TO_LEFT', 0.5).from.x).toBe(0.5)
    expect(transitionFrames('MOVE_OUT_TO_TOP', 0.5).from.y).toBe(0.5)
    expect(transitionFrames('SLIDE_OUT_TO_BOTTOM', 0.5).from.y).toBe(-0.5)
    expect(transitionFrames('SLIDE_OUT_TO_LEFT', 0).to).toEqual({
      x: -0.25,
      y: 0,
      opacity: 1,
      dim: 0.5
    })
  })

  test('Dissolve fades the new slide in over the old, which stays as it is', () => {
    expect(transitionFrames('DISSOLVE', 0.3)).toEqual({
      from: { x: 0, y: 0, opacity: 1, dim: 0 },
      to: { x: 0, y: 0, opacity: 0.3, dim: 0 },
      above: 'to'
    })
  })
})

describe('layer animations', () => {
  test('a layer sliding in starts 300 slide pixels back and fades in', () => {
    const animation = { style: 'SLIDE_FROM_LEFT', phase: 'IN' } as const
    const linear = easingPreset('LINEAR')
    expect(layerFrameAt(animation, linear, 0, 1)).toEqual({ x: -300, y: 0, opacity: 0 })
    expect(layerFrameAt(animation, linear, 0.5, 1)).toEqual({ x: -150, y: 0, opacity: 0.5 })
    expect(layerFrameAt(animation, linear, 1, 1)).toEqual({ x: 0, y: 0, opacity: 1 })
  })

  test('a layer going out keeps moving the same way as it fades', () => {
    const animation = { style: 'SLIDE_FROM_TOP', phase: 'OUT' } as const
    const frame = layerFrameAt(animation, easingPreset('LINEAR'), 0.25, 1)
    expect(frame).toEqual({ x: 0, y: 75, opacity: 0.75 })
  })

  test('a spring step plays at the spring’s own pace, over the time it takes to settle', () => {
    const spring = easingPreset('GENTLE_SPRING')
    const seconds = easingSeconds(spring, 0.6)
    const animation = { style: 'SLIDE_FROM_RIGHT', phase: 'IN' } as const
    for (const elapsed of [0.05, 0.15, 0.3, 0.6]) {
      const position = easingPosition(spring, elapsed, 0.6)
      expect(layerFrameAt(animation, spring, elapsed, seconds).x).toBeCloseTo(
        300 * (1 - position),
        6
      )
    }
  })

  test('an In layer is hidden until its step plays, an Out layer after it', () => {
    expect(layerAtRest({ phase: 'IN' }, false).opacity).toBe(0)
    expect(layerAtRest({ phase: 'OUT' }, true).opacity).toBe(0)
  })
})

describe('easings over time', () => {
  test('a cubic eases over the duration it is given', () => {
    const out = easingPreset('OUT_CUBIC')
    expect(easingPosition(out, 0.5, 1)).toBeCloseTo(
      bezierPosition({ x1: 0, y1: 0, x2: 0.58, y2: 1 }, 0.5)
    )
    // Figma's Ease out was at 0.68 halfway through a one-second transition.
    expect(easingPosition(out, 0.5, 1)).toBeCloseTo(0.68, 1)
    expect(easingPosition(out, 1.5, 3)).toBeCloseTo(easingPosition(out, 0.5, 1))
  })

  test("the spring presets overshoot as much and as soon as Figma's", () => {
    // Measured in Figma's presenter at 60 frames a second: the first peak and when it came.
    const measured = {
      GENTLE_SPRING: { value: 1.027, seconds: 0.46 },
      SPRING_PRESET_ONE: { value: 1.106, seconds: 0.21 },
      SPRING_PRESET_TWO: { value: 1.362, seconds: 0.13 }
    } as const
    for (const [curve, peak] of Object.entries(measured)) {
      const spring = easingSpring(easingPreset(curve as keyof typeof measured))
      const computed = spring && springPeak(spring)
      expect(computed?.value).toBeCloseTo(peak.value, 2)
      expect(Math.abs((computed?.seconds ?? 0) - peak.seconds)).toBeLessThan(0.03)
    }
    // Slow never overshoots, and a spring ignores the duration it is given.
    const slow = easingPreset('SPRING_PRESET_THREE')
    expect(springPeak(easingSpring(slow) ?? { stiffness: 0, damping: 0, mass: 1 })).toBeUndefined()
    expect(easingPosition(slow, 0.2, 1)).toBe(easingPosition(slow, 0.2, 5))
  })
})

describe("Figma's panel names for transitions", () => {
  test('a kind and an arrow name a style, the out styles mirrored as Figma names them', () => {
    expect(transitionStyle('SLIDE_IN', 'LEFT')).toBe('SLIDE_FROM_RIGHT')
    expect(transitionStyle('SLIDE_OUT', 'RIGHT')).toBe('SLIDE_OUT_TO_LEFT')
    expect(transitionStyle('MOVE_OUT', 'DOWN')).toBe('MOVE_OUT_TO_TOP')
    expect(transitionStyle('DISSOLVE', 'UP')).toBe('DISSOLVE')
    for (const style of SLIDE_TRANSITION_STYLES) {
      const direction = transitionDirection(style) ?? 'LEFT'
      expect(transitionStyle(transitionKind(style), direction)).toBe(style)
    }
  })

  test('a layer slides the way its arrow points', () => {
    expect(layerAnimationStyle('RIGHT')).toBe('SLIDE_FROM_LEFT')
    expect(layerAnimationDirection('SLIDE_FROM_BOTTOM')).toBe('UP')
    expect(layerAnimationStyle(null)).toBe('FADE')
  })
})
