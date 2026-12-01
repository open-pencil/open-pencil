import { describe, expect, test } from 'bun:test'

import {
  defaultKeyframeEasing,
  layerMotionAt,
  motionTarget,
  segmentProgress,
  trackValueAt,
  type KeyframeTrack
} from '@open-pencil/scene-graph/motion'
import { createDefaultNode } from '@open-pencil/scene-graph/node-defaults'
import {
  easingForBezier,
  easingPreset,
  settleSpan,
  springWithBounce
} from '@open-pencil/scene-graph/variables'

const at = (time: number, value: number, curve: Parameters<typeof easingPreset>[0] = 'LINEAR') => ({
  time,
  value: { type: 'FLOAT' as const, value },
  easing: easingPreset(curve)
})

const track = (...keyframes: ReturnType<typeof at>[]): KeyframeTrack => ({
  operation: 'SET',
  keyframes
})

/** A value's number, for tracks of numbers. */
const number = (track: KeyframeTrack, time: number) => {
  const value = trackValueAt(track, time)
  return value?.type === 'FLOAT' ? value.value : Number.NaN
}

// Progress at 0.1 s steps of a one-second segment, read from Figma's 60 fps MP4 export of a layer
// moving 800 px (2026-12-01).
const FIGMA = {
  EASE_IN: [0, 0.017, 0.062, 0.13, 0.215, 0.315, 0.429, 0.555, 0.692, 0.839, 1],
  EASE_OUT: [0, 0.161, 0.308, 0.445, 0.571, 0.685, 0.785, 0.87, 0.938, 0.983, 1],
  EASE_OUT_BACK: [0, 0.296, 0.542, 0.738, 0.886, 0.988, 1.046, 1.066, 1.054, 1.022, 1],
  CUSTOM: [0, 0.156, 0.5, 0.688, 0.802, 0.878, 0.929, 0.963, 0.985, 0.996, 1],
  DEFAULT: [0, 0.015, 0.065, 0.16, 0.309, 0.5, 0.691, 0.84, 0.935, 0.985, 1]
}

describe('a segment eases as Figma eases it', () => {
  const steps = (easing: ReturnType<typeof easingPreset>) =>
    Array.from({ length: 11 }, (_, step) => segmentProgress(easing, step / 10, 1))

  test('cubic curves follow the measured curve', () => {
    const near = (got: number[], want: number[]) =>
      got.forEach((value, index) => expect(value).toBeCloseTo(want[index], 2))
    near(steps(easingPreset('IN_CUBIC')), FIGMA.EASE_IN)
    near(steps(easingPreset('OUT_CUBIC')), FIGMA.EASE_OUT)
    near(steps(easingPreset('OUT_BACK_CUBIC')), FIGMA.EASE_OUT_BACK)
    near(steps(easingForBezier({ x1: 0.2, y1: 0, x2: 0, y2: 1 })), FIGMA.CUSTOM)
    near(steps(defaultKeyframeEasing()), FIGMA.DEFAULT)
  })

  test('Hold keeps the value until the keyframe', () => {
    expect(segmentProgress(easingPreset('HOLD'), 0.99, 1)).toBe(0)
    expect(segmentProgress(easingPreset('HOLD'), 1, 1)).toBe(1)
  })

  test('a spring is fitted into its segment and lands on the keyframe', () => {
    const spring = easingPreset('CUSTOM_SPRING')
    expect(segmentProgress(spring, 0.5, 1)).toBeGreaterThan(0.9)
    expect(segmentProgress(spring, 1, 1)).toBe(1)
    // The same spring over twice the time is the same curve, twice as slow.
    expect(segmentProgress(spring, 0.5, 2)).toBeCloseTo(segmentProgress(spring, 0.25, 1), 6)
  })
})

describe('a track plays its keyframes', () => {
  test('the easing of the keyframe a segment arrives at shapes it', () => {
    const arriving = track(at(0, 0, 'IN_CUBIC'), at(1, 100, 'LINEAR'))
    expect(number(arriving, 0.5)).toBeCloseTo(50, 6)
  })

  test('it holds the first value before it starts and the last after it ends', () => {
    const moves = track(at(0.5, 10), at(1, 20))
    expect(number(moves, 0)).toBe(10)
    expect(number(moves, 3)).toBe(20)
  })

  test('it plays each segment between its own keyframes', () => {
    const moves = track(at(0, 0), at(1, 100), at(3, 0))
    expect(number(moves, 0.5)).toBeCloseTo(50, 6)
    expect(number(moves, 2)).toBeCloseTo(50, 6)
  })

  test('colors mix channel by channel', () => {
    const fades: KeyframeTrack = {
      operation: 'SET',
      keyframes: [
        {
          time: 0,
          value: { type: 'COLOR', value: { r: 1, g: 0, b: 0, a: 1 } },
          easing: easingPreset('LINEAR')
        },
        {
          time: 1,
          value: { type: 'COLOR', value: { r: 0, g: 0, b: 1, a: 0 } },
          easing: easingPreset('LINEAR')
        }
      ]
    }
    const mixed = trackValueAt(fades, 0.25)
    expect(mixed?.type).toBe('COLOR')
    const color = mixed?.type === 'COLOR' ? mixed.value : { r: 0, g: 0, b: 0, a: 0 }
    expect([color.r, color.g, color.b, color.a].map((channel) => channel.toFixed(4))).toEqual([
      '0.7500',
      '0.0000',
      '0.2500',
      '0.7500'
    ])
  })
})

describe('a layer animates its fields', () => {
  test('a track on a layer field starts from nothing of its own; offsets add to it', () => {
    const node = createDefaultNode(() => 'layer', 'RECTANGLE', { opacity: 0.5, width: 100 })
    node.keyframeTracks = {
      opacity: track(at(0, 0), at(1, 1)),
      width: { operation: 'OFFSET', keyframes: [at(0, 0), at(1, 50)] },
      'motion/translationX': track(at(0, 0), at(1, 200))
    }
    const values = layerMotionAt(node, 0.5)
    expect(values.get('opacity')).toEqual({ type: 'FLOAT', value: 0.5 })
    expect(values.get('width')).toEqual({ type: 'FLOAT', value: 125 })
    expect(values.get('motion/translationX')).toEqual({ type: 'FLOAT', value: 100 })
  })

  test('a track for a paint the layer no longer has animates nothing', () => {
    const node = createDefaultNode(() => 'layer', 'RECTANGLE', { fills: [] })
    node.keyframeTracks = { 'fills/0/opacity': track(at(0, 0), at(1, 1)) }
    expect(layerMotionAt(node, 0.5).size).toBe(0)
  })

  test('addresses name layer, motion, paint and effect fields', () => {
    expect(motionTarget('opacity')).toEqual({ kind: 'node', field: 'opacity' })
    expect(motionTarget('motion/scale')).toEqual({ kind: 'motion', field: 'scale' })
    expect(motionTarget('strokes/2/color')).toEqual({
      kind: 'paint',
      list: 'strokes',
      index: 2,
      field: 'color'
    })
    expect(motionTarget('effects/0/refractionRadius')).toEqual({
      kind: 'effect',
      index: 0,
      field: 'refractionRadius'
    })
    expect(motionTarget('x')).toBeNull()
    expect(motionTarget('motion/skew')).toBeNull()
  })
})

describe('a spring fitted into a segment settles as Figma’s do', () => {
  // ω × duration of springs Figma fitted into 0.5, 1 and 2 s segments, from its 60 fps export
  // (2026-12-01): the same for every duration, so a function of bounce alone.
  const FITTED: [number, number][] = [
    [0, 11.18],
    [0.1, 8.92],
    [0.25, 10.22],
    [0.5, 14.725],
    [0.75, 28.55],
    [0.9, 70.05],
    [0.95, 139.15]
  ]

  test('its span at a natural frequency of 1 is Figma’s, bounce by bounce', () => {
    for (const [bounce, measured] of FITTED)
      expect(Math.abs(settleSpan(1 - bounce) / measured - 1)).toBeLessThan(0.001)
  })

  test('a spring of bounce 0.3 over one second follows Figma’s curve', () => {
    // Figma's progress at 0.1 s steps (2026-12-01).
    const figma = [0, 0.345, 0.78, 0.997, 1.046, 1.031, 1.011, 1, 0.998, 0.998, 1]
    const spring = { easing: 'CUSTOM_SPRING' as const, spring: springWithBounce(0.3) }
    figma.forEach((value, step) =>
      expect(segmentProgress(spring, step / 10, 1)).toBeCloseTo(value, 2)
    )
  })
})

test('an undamped spring swings without settling and stays a number', () => {
  const undamped = {
    easing: 'CUSTOM_SPRING' as const,
    spring: { stiffness: 100, damping: 0, mass: 1 }
  }
  const values = [0.1, 0.25, 0.5, 0.75, 0.9].map((seconds) => segmentProgress(undamped, seconds, 1))
  expect(values.every(Number.isFinite)).toBe(true)
  expect(values.every((value) => value >= 0 && value <= 2)).toBe(true)
  expect(segmentProgress(undamped, 1, 1)).toBe(1)
})
