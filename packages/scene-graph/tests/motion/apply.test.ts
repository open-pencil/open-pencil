import { expect, test } from 'bun:test'

import type { Effect } from '@open-pencil/scene-graph'
import { animatedLayer, motionBaseValue, type KeyframeValue } from '@open-pencil/scene-graph/motion'
import { createDefaultNode } from '@open-pencil/scene-graph/node-defaults'

const float = (value: number): KeyframeValue => ({ type: 'FLOAT', value })

test('an animated layer draws the fields its tracks change and leaves the layer as it is', () => {
  const node = createDefaultNode(() => 'box', 'RECTANGLE', {
    opacity: 1,
    fills: [{ type: 'SOLID', color: { r: 1, g: 0, b: 0, a: 1 }, opacity: 1, visible: true }]
  })
  const layer = animatedLayer(
    node,
    new Map<string, KeyframeValue>([
      ['opacity', float(0.25)],
      ['fills/0/color', { type: 'COLOR', value: { r: 0, g: 0, b: 1, a: 1 } }],
      ['fills/3/color', { type: 'COLOR', value: { r: 0, g: 1, b: 0, a: 1 } }]
    ])
  )
  expect(layer.fields.opacity).toBe(0.25)
  expect(layer.fields.fills?.[0].color).toEqual({ r: 0, g: 0, b: 1, a: 1 })
  expect(layer.fields.fills).toHaveLength(1)
  expect(node.fills[0].color).toEqual({ r: 1, g: 0, b: 0, a: 1 })
})

test('motion fields make one move, turn, and scale; pairs and single axes combine', () => {
  const node = createDefaultNode(() => 'box', 'RECTANGLE')
  const { transform } = animatedLayer(
    node,
    new Map<string, KeyframeValue>([
      ['motion/translation', { type: 'VECTOR', value: { x: 10, y: 20 } }],
      ['motion/translationX', float(5)],
      ['motion/rotation', float(45)],
      ['motion/scale', { type: 'VECTOR', value: { x: 2, y: 2 } }],
      ['motion/scaleY', float(0.5)]
    ])
  )
  // Figma turns counterclockwise for a positive angle; the layer's own rotation is clockwise.
  expect(transform).toEqual({ x: 15, y: 20, rotation: -45, scaleX: 2, scaleY: 1 })
})

test('an animated stroke weight is the weight every stroke draws with', () => {
  const node = createDefaultNode(() => 'line', 'VECTOR', {
    strokes: [
      {
        type: 'SOLID',
        color: { r: 0, g: 0, b: 0, a: 1 },
        opacity: 1,
        visible: true,
        weight: 2,
        align: 'CENTER'
      }
    ],
    strokeWeight: 2
  })
  const { fields } = animatedLayer(node, new Map([['strokeWeight', float(10)]]))
  expect(fields.strokes?.map((stroke) => stroke.weight)).toEqual([10])
  expect(node.strokes[0].weight).toBe(2)
})

test('a glass effect’s depth and a progressive blur’s start animate on the effect that keeps them', () => {
  const effect = (extra: Pick<Effect, 'type'> & Partial<Effect>): Effect => ({
    color: { r: 0, g: 0, b: 0, a: 1 },
    offset: { x: 0, y: 0 },
    radius: 4,
    spread: 0,
    visible: true,
    ...extra
  })
  const node = createDefaultNode(() => 'glass', 'RECTANGLE', {
    effects: [
      effect({
        type: 'GLASS',
        glass: { refraction: 0.5, depth: 20, lightAngle: 45, lightIntensity: 0.5, dispersion: 0 }
      }),
      effect({
        type: 'LAYER_BLUR',
        progressive: { startRadius: 0, startOffset: { x: 0.5, y: 0 }, endOffset: { x: 0.5, y: 1 } }
      })
    ]
  })
  expect(motionBaseValue(node, { kind: 'effect', index: 0, field: 'refractionRadius' })).toEqual(
    float(20)
  )
  const { fields } = animatedLayer(
    node,
    new Map([
      ['effects/0/refractionRadius', float(40)],
      ['effects/1/startRadius', float(8)]
    ])
  )
  expect(fields.effects?.[0].glass?.depth).toBe(40)
  expect(fields.effects?.[1].progressive?.startRadius).toBe(8)
  expect(node.effects[0].glass?.depth).toBe(20)
})
