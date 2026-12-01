import { expect, test } from 'bun:test'

import { animatedLayer, type KeyframeValue } from '@open-pencil/scene-graph/motion'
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
  expect(transform).toEqual({ x: 15, y: 20, rotation: 45, scaleX: 2, scaleY: 1 })
})
