import { describe, expect, test } from 'bun:test'

import {
  KEYFRAME_GAP,
  keyField,
  keyframeIndexAt,
  keyframeTimeBefore,
  keyableTrackValue,
  keyableValueAt,
  movePreset,
  removeKeyframe,
  retimeKeyframe,
  trimPreset,
  type KeyframeTrack
} from '@open-pencil/scene-graph/motion'
import { createDefaultNode } from '@open-pencil/scene-graph/node-defaults'
import { easingPreset } from '@open-pencil/scene-graph/variables'

const float = (value: number) => ({ type: 'FLOAT' as const, value })
const track = (...stops: [number, number][]): KeyframeTrack => ({
  operation: 'SET',
  keyframes: stops.map(([time, value]) => ({
    time,
    value: float(value),
    easing: easingPreset('LINEAR')
  }))
})
const times = (t: KeyframeTrack | null) => t?.keyframes.map((k) => k.time)
const values = (t: KeyframeTrack) =>
  t.keyframes.map((k) => (k.value.type === 'FLOAT' ? k.value.value : null))
const HALF_FRAME = 1 / 120

describe('retimeKeyframe', () => {
  test('moves a keyframe but never past its neighbours', () => {
    const t = track([0, 0], [1, 1], [2, 2])
    expect(times(retimeKeyframe(t, 1, 1.5))).toEqual([0, 1.5, 2])
    expect(times(retimeKeyframe(t, 1, 5))).toEqual([0, 2 - KEYFRAME_GAP, 2])
    expect(times(retimeKeyframe(t, 1, -1))).toEqual([0, KEYFRAME_GAP, 2])
    expect(times(retimeKeyframe(t, 0, -1))).toEqual([0, 1, 2])
  })
})

describe('removeKeyframe', () => {
  test('leaves no track once the last keyframe goes', () => {
    expect(times(removeKeyframe(track([0, 0], [1, 1]), 0))).toEqual([1])
    expect(removeKeyframe(track([0, 0]), 0)).toBeNull()
  })
})

describe('keyField', () => {
  const base = {
    operation: 'SET' as const,
    value: float(45),
    from: float(0),
    tolerance: HALF_FRAME
  }

  test("starts a new track from the field's old value at the layer's keyframe before", () => {
    // Figma keys 45° at 1 s on an unkeyed field as 0° at 0.6 s, the layer's keyframe before, and 45° at 1 s.
    const keyed = keyField({ ...base, track: undefined, time: 1, start: 0.6 })
    expect(times(keyed)).toEqual([0.6, 1])
    expect(values(keyed)).toEqual([0, 45])
    expect(keyed.keyframes[1].easing).toEqual({
      easing: 'CUSTOM_CUBIC',
      bezier: { x1: 0.5, y1: 0, x2: 0.5, y2: 1 }
    })
  })

  test('starts a new track at the start, or keys only the playhead there', () => {
    expect(times(keyField({ ...base, track: undefined, time: 1, start: null }))).toEqual([0, 1])
    expect(times(keyField({ ...base, track: undefined, time: 0, start: null }))).toEqual([0])
  })

  test('sets the keyframe at the playhead, or adds one in order', () => {
    const t = track([0, 0], [1, 1])
    expect(values(keyField({ ...base, track: t, time: 1 + HALF_FRAME / 2, start: 0 }))).toEqual([
      0, 45
    ])
    const added = keyField({ ...base, track: t, time: 0.5, start: 0 })
    expect(times(added)).toEqual([0, 0.5, 1])
    expect(values(added)).toEqual([0, 45, 1])
  })
})

describe('keyframeTimeBefore', () => {
  test("is the layer's latest keyframe before the playhead, on any field", () => {
    const node = createDefaultNode(() => 'layer', 'RECTANGLE', {
      keyframeTracks: { opacity: track([0, 0], [0.6, 1]), width: track([0.2, 10], [1.4, 20]) }
    })
    expect(keyframeTimeBefore(node, 1, HALF_FRAME)).toBe(0.6)
    expect(keyframeTimeBefore(node, 0, HALF_FRAME)).toBeNull()
  })
})

describe('presets on the timeline', () => {
  const rotation = { kind: 'rotation' as const, settings: { duration: 0.8 }, offset: 0.4 }

  test('move from where they start, never before the timeline', () => {
    expect(movePreset(rotation, 1).offset).toBe(1)
    expect(movePreset(rotation, -1).offset).toBe(0)
  })

  test('trim from either end, keeping a least length', () => {
    expect(trimPreset(rotation, 0.2, 1.2, 0.05)).toMatchObject({
      offset: 0.2,
      settings: { duration: 1 }
    })
    const squeezed = trimPreset(rotation, 1.2, 1.2, 0.05)
    expect(squeezed.offset).toBeCloseTo(1.15)
    expect(squeezed.settings.duration).toBeCloseTo(0.05)
  })
})

describe('a keyframe without room to move', () => {
  test('stays where it is when its neighbours are closer than the gap', () => {
    const t = track([0, 0], [0.0005, 1])
    expect(times(retimeKeyframe(t, 0, 0))).toEqual([0, 0.0005])
  })
})

describe('keyframeIndexAt', () => {
  test('picks the nearest keyframe within half a frame, an exact one first', () => {
    const t = track([0, 0], [1.999, 1], [2, 2])
    expect(keyframeIndexAt(t.keyframes, 2)).toBe(2)
    expect(keyframeIndexAt(t.keyframes, 1.5)).toBe(-1)
  })
})

describe('presets within the timeline', () => {
  const rotation = { kind: 'rotation' as const, settings: { duration: 0.8 }, offset: 0.4 }

  test('move no later than ends with the timeline', () => {
    expect(movePreset(rotation, 1.8, 2).offset).toBeCloseTo(1.2)
  })

  test('trim to the end of the timeline at most', () => {
    const trimmed = trimPreset(rotation, 0.4, 3, 0.05, 2)
    expect(trimmed.offset).toBe(0.4)
    expect(trimmed.settings.duration).toBeCloseTo(1.6)
  })
})

describe('a key under a preset', () => {
  test('stores what keeps the layer showing the value keyed, the preset applied after it', () => {
    const node = createDefaultNode(() => 'layer', 'RECTANGLE', {
      motionPresets: [{ kind: 'opacity', settings: { duration: 1 }, offset: 0 }]
    })
    const time = 0.5
    const { address, operation, value } = keyableTrackValue(node, 'opacity', 0.5, time)
    const keyed = {
      ...node,
      keyframeTracks: {
        [address]: { operation, keyframes: [{ time, value, easing: easingPreset('LINEAR') }] }
      }
    }
    expect(keyableValueAt(keyed, 'opacity', time)).toBeCloseTo(0.5)
  })
})
