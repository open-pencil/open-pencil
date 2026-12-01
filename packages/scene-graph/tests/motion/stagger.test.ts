import { describe, expect, test } from 'bun:test'

import { mapValues } from 'es-toolkit/object'

import { SceneGraph } from '@open-pencil/scene-graph'
import {
  animatedLayer,
  animatesUnder,
  layerMotionEnd,
  staggerPieceAt,
  staggerPieces,
  staggerSteps,
  type MotionPreset
} from '@open-pencil/scene-graph/motion'
import { createDefaultNode } from '@open-pencil/scene-graph/node-defaults'
import { easingPreset } from '@open-pencil/scene-graph/variables'

const stagger = (settings: MotionPreset['settings'] = {}, offset = 0): MotionPreset => ({
  kind: 'text_stagger',
  settings: { easing: easingPreset('LINEAR'), ...settings },
  offset
})

/** How far above its place each of `count` pieces is, `frame` sixtieths of a second in. */
function heights(preset: MotionPreset, count: number, frame: number): number[] {
  const { stepOf, steps } = staggerSteps(preset, count, 'text')
  return stepOf.map((step) => Math.round(-staggerPieceAt(preset, step, steps, frame / 60).y) + 0)
}

/** A piece's motion at `time`, with no negative zeros. */
const pieceAt = (preset: MotionPreset, time: number) =>
  mapValues(staggerPieceAt(preset, 0, 1, time), (value) => value + 0)

// As Figma plays a text stagger, from its 60 fps export of each setting (2026-12-01).
describe('Figma’s text stagger', () => {
  test('plays the whole text over its duration, each piece starting halfway through the last', () => {
    // Four pieces take 0.2 s each, a step 0.1 s apart; two take a third of a second.
    expect(heights(stagger(), 4, 0)).toEqual([40, 40, 40, 40])
    expect(heights(stagger(), 4, 9)).toEqual([10, 30, 40, 40])
    expect(heights(stagger(), 4, 21)).toEqual([0, 0, 10, 30])
    expect(heights(stagger(), 2, 12)).toEqual([16, 36])
  })

  test('its overlap sets how much of each piece the next one overlaps', () => {
    expect(heights(stagger({ presetStaggerOverlap: 0 }), 4, 3)).toEqual([24, 40, 40, 40])
    expect(heights(stagger({ presetStaggerOverlap: 100 }), 4, 3)).toEqual([36, 36, 36, 36])
  })

  test('its order plays pieces right to left, or from the centre out', () => {
    expect(heights(stagger({ textDelayOrder: 'RIGHT_LEFT' }), 4, 9)).toEqual([40, 40, 30, 10])
    // Five pieces from the centre take three steps of a quarter second each.
    expect(heights(stagger({ textDelayOrder: 'CENTER_OUT' }), 5, 9)).toEqual([40, 36, 16, 36, 40])
  })

  test('a random order is the same each time for a layer', () => {
    const preset = stagger({ textDelayOrder: 'RANDOM' })
    const { stepOf } = staggerSteps(preset, 6, 'a')
    expect(stepOf.toSorted()).toEqual([0, 1, 2, 3, 4, 5])
    expect(staggerSteps(preset, 6, 'a').stepOf).toEqual(stepOf)
  })

  test('playing out, a piece leaves its place toward its direction', () => {
    const out = stagger({ animationDirection: 'out', direction: 'left' })
    expect(pieceAt(out, 0)).toMatchObject({ x: 0, y: 0 })
    expect(pieceAt(out, 0.5)).toMatchObject({ x: -40, y: 0 })
  })

  test('starts after its delay', () => {
    expect(heights(stagger({}, 0.3), 4, 21)).toEqual([30, 40, 40, 40])
  })

  test('turns, scales, fades and blurs a piece by the amounts switched on', () => {
    const all = stagger({
      positionEnabled: false,
      rotationEnabled: true,
      scaleEnabled: true,
      scaleAmount: 200,
      opacityEnabled: true,
      blurEnabled: true
    })
    // Turning clockwise into place, a piece starts turned the other way round.
    expect(pieceAt(all, 0.25)).toEqual({
      x: 0,
      y: 0,
      rotation: -90,
      scale: 1.5,
      opacity: 0.5,
      blur: 10
    })
    expect(
      staggerPieceAt(stagger({ ...all.settings, rotationDirection: 'counterClockwise' }), 0, 1, 0)
        .rotation
    ).toBe(180)
  })
})

test('a stagger turning out clockwise turns clockwise, as turning in does', () => {
  const turning = { positionEnabled: false, rotationEnabled: true, rotationAmount: 90 }
  // The renderer's angles are clockwise: coming in from -90 and going out to +90 both turn that way.
  expect(pieceAt(stagger(turning), 0).rotation).toBe(-90)
  expect(pieceAt(stagger({ ...turning, animationDirection: 'out' }), 0.5).rotation).toBe(90)
  expect(
    pieceAt(
      stagger({ ...turning, animationDirection: 'out', rotationDirection: 'counterClockwise' }),
      0.5
    ).rotation
  ).toBe(-90)
})

test('a stagger with no duration has played at its start', () => {
  expect(pieceAt(stagger({ duration: 0 }, 0.3), 0.3).y).toBe(0)
  expect(pieceAt(stagger({ duration: 0 }, 0.3), 0.2).y).toBe(-40)
})

describe('the pieces of a staggered text', () => {
  const pieces = (text: string, grouping: Parameters<typeof staggerPieces>[1]) => {
    const { pieceOf, count } = staggerPieces(text, grouping)
    return { pieceOf: Array.from(pieceOf), count }
  }

  test('characters, spaces included, or without them', () => {
    expect(pieces('ab c', 'CHARACTER')).toEqual({ pieceOf: [0, 1, 2, 3], count: 4 })
    // A space goes with the piece before it.
    expect(pieces('ab c', 'CHARACTER_NO_WHITESPACE')).toEqual({ pieceOf: [0, 1, 1, 2], count: 3 })
  })

  test('a character of several code units is one piece', () => {
    expect(pieces('a👍🏽b', 'CHARACTER')).toEqual({ pieceOf: [0, 1, 1, 1, 1, 2], count: 3 })
  })

  test('words and paragraphs', () => {
    expect(pieces('ab cd\nef', 'WORD')).toEqual({ pieceOf: [0, 0, 0, 1, 1, 1, 2, 2], count: 3 })
    expect(pieces('ab\ncd', 'PARAGRAPH')).toEqual({ pieceOf: [0, 0, 0, 1, 1], count: 2 })
  })
})

test('a text plays its staggers and its timeline lasts until they end', () => {
  const preset = stagger({ duration: 1 }, 0.5)
  const text = createDefaultNode(() => 'text', 'TEXT', { text: 'Hi', motionPresets: [preset] })
  expect(animatedLayer(text, new Map(), 0.2).stagger).toEqual({ presets: [preset], time: 0.2 })
  expect(layerMotionEnd(text)).toBe(1.5)
  const box = createDefaultNode(() => 'box', 'RECTANGLE', { motionPresets: [preset] })
  expect(animatedLayer(box, new Map(), 0.2).stagger).toBeUndefined()
})

test('a frame whose layers only apply presets still plays its timeline', () => {
  const graph = new SceneGraph()
  const frame = graph.createNode('FRAME', graph.getPages()[0].id, {})
  graph.createNode('TEXT', frame.id, { text: 'Hi', motionPresets: [stagger()] })
  expect(animatesUnder(graph, frame.id)).toBe(true)
  expect(animatesUnder(graph, graph.createNode('FRAME', graph.getPages()[0].id, {}).id)).toBe(false)
})
