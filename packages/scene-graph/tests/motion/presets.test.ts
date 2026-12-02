import { describe, expect, test } from 'bun:test'

import {
  layerMotionAt,
  presetTracks,
  type MotionPreset,
  type MotionPresetKind
} from '@open-pencil/scene-graph/motion'
import { createDefaultNode } from '@open-pencil/scene-graph/node-defaults'
import { easingPreset } from '@open-pencil/scene-graph/variables'

const preset = (
  kind: MotionPresetKind,
  settings: MotionPreset['settings'] = {},
  offset = 0
): MotionPreset => ({ kind, settings, offset })

/** A 40 × 40 layer applying `presets`, its animated fields at `time`. */
function at(time: number, ...presets: MotionPreset[]) {
  const node = createDefaultNode(() => 'layer', 'RECTANGLE', {
    width: 40,
    height: 40,
    motionPresets: presets
  })
  return Object.fromEntries(layerMotionAt(node, time))
}

const linear = { easing: easingPreset('LINEAR') }

// As Figma's presets play, from its 60 fps export of each (2026-12-01).
describe('Figma’s motion presets', () => {
  test('position slides 200 px in from its side over half a second, Ease out', () => {
    expect(at(0, preset('position'))['motion/translation']).toEqual({
      type: 'VECTOR',
      value: { x: -200, y: 0 }
    })
    // Ease out is at 0.308 a fifth of the way.
    const value = at(0.1, preset('position'))['motion/translation']
    expect(value?.type === 'VECTOR' && value.value.x).toBeCloseTo(-200 * (1 - 0.308), 0)
    expect(at(0.5, preset('position', { direction: 'top' }))['motion/translation']).toEqual({
      type: 'VECTOR',
      value: { x: 0, y: 0 }
    })
    expect(at(0.5, preset('position', { type: 'slide_out', ...linear }))).toEqual({
      'motion/translation': { type: 'VECTOR', value: { x: -200, y: 0 } }
    })
  })

  test('a diagonal direction slides on both axes', () => {
    expect(at(0, preset('position', { direction: 'bottom_right' }))['motion/translation']).toEqual({
      type: 'VECTOR',
      value: { x: 200, y: 200 }
    })
  })

  test('custom position moves from its start to its end offset on its axis', () => {
    const custom = preset('position', { type: 'custom', axis: 'x', startX: -100, endX: 50 })
    expect(at(0, custom)['motion/translation']).toEqual({
      type: 'VECTOR',
      value: { x: -100, y: 0 }
    })
    expect(at(1, custom)['motion/translation']).toEqual({ type: 'VECTOR', value: { x: 50, y: 0 } })
  })

  test('a delay starts the preset later and holds its start until then', () => {
    const delayed = preset('position', { ...linear }, 0.5)
    expect(at(0.3, delayed)['motion/translation']).toEqual({
      type: 'VECTOR',
      value: { x: -200, y: 0 }
    })
    expect(at(0.75, delayed)['motion/translation']).toEqual({
      type: 'VECTOR',
      value: { x: -100, y: 0 }
    })
  })

  test('opacity, scale, and size scale and offset the layer’s own values', () => {
    expect(at(0.25, preset('opacity', linear)).opacity).toEqual({ type: 'FLOAT', value: 0.5 })
    expect(
      at(0, preset('opacity', { type: 'custom', startFrame: 20, endFrame: 80 })).opacity
    ).toEqual({
      type: 'FLOAT',
      value: 0.2
    })
    expect(at(0, preset('scale'))['motion/scale']).toEqual({
      type: 'VECTOR',
      value: { x: 1.2, y: 1.2 }
    })
    expect(at(0, preset('scale', { amount: 50 }))['motion/scale']).toEqual({
      type: 'VECTOR',
      value: { x: 0.5, y: 0.5 }
    })
    expect(at(0, preset('size'))).toMatchObject({
      width: { type: 'FLOAT', value: 90 },
      height: { type: 'FLOAT', value: 90 }
    })
    expect(at(0.5, preset('size', { type: 'resize_out', amount: 100 })).width).toEqual({
      type: 'FLOAT',
      value: 140
    })
  })

  test('a custom scale takes Figma’s ends for those it leaves out: 120% to 100%', () => {
    const scale = (settings: MotionPreset['settings'], time: number) =>
      at(time, preset('scale', { type: 'custom', ...settings }))['motion/scale']
    expect(scale({}, 0)).toEqual({ type: 'VECTOR', value: { x: 1.2, y: 1.2 } })
    expect(scale({}, 0.5)).toEqual({ type: 'VECTOR', value: { x: 1, y: 1 } })
    expect(scale({ axis: 'w', wEndWithoutDivider: 50 }, 0)).toEqual({
      type: 'VECTOR',
      value: { x: 1.2, y: 1 }
    })
  })

  test('rotation turns in clockwise from 180°, counterclockwise when set, and out the same way', () => {
    // Figma's angles are counterclockwise: a clockwise turn in starts at +180.
    expect(at(0, preset('rotation'))['motion/rotation']).toEqual({ type: 'FLOAT', value: 180 })
    expect(at(0, preset('rotation', { direction: 'counterClockwise' }))['motion/rotation']).toEqual(
      {
        type: 'FLOAT',
        value: -180
      }
    )
    expect(at(0.5, preset('rotation', { type: 'rotateOut' }))['motion/rotation']).toEqual({
      type: 'FLOAT',
      value: -180
    })
  })

  test('presets play after the layer’s own tracks and one another', () => {
    const node = createDefaultNode(() => 'layer', 'RECTANGLE', {
      motionPresets: [
        preset('position', linear),
        preset('position', { ...linear, direction: 'top' })
      ]
    })
    expect(layerMotionAt(node, 0).get('motion/translation')).toEqual({
      type: 'VECTOR',
      value: { x: -200, y: -200 }
    })
  })

  test('path draws, erases, and travels along a layer’s stroke by trimming it', () => {
    const trims = (settings: MotionPreset['settings'], time = 0.25) => {
      const values = at(time, preset('path', { ...linear, ...settings }))
      const start = values['motion/trimStart']
      const end = values['motion/trimEnd']
      return [start?.type === 'FLOAT' ? start.value : 0, end?.type === 'FLOAT' ? end.value : 1]
    }
    expect(trims({})).toEqual([0, 0.5])
    expect(trims({ direction: 'reverse' })).toEqual([0.5, 1])
    expect(trims({ type: 'erase' })).toEqual([0.5, 1])
    expect(trims({ type: 'erase', direction: 'reverse' })).toEqual([0, 0.5])
    expect(trims({ type: 'travel' })).toEqual([0.45, 0.55])
    // Figma's combined custom trim wraps round once its start passes its end.
    expect(trims({ type: 'custom', axis: 'combined' }, 0)).toEqual([1, 0.2])
  })

  test('text stagger presets play nothing yet', () => {
    expect(presetTracks(preset('text_stagger'))).toEqual({})
  })
})
