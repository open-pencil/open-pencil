import { describe, expect, test } from 'bun:test'

import { applyGradientTransform } from '@open-pencil/scene-graph/gradient'
import { expectDefined } from '@open-pencil/test-support/assert'

import {
  color,
  context,
  fill,
  frame,
  gradient,
  readLayers,
  rectangle,
  style
} from './helpers/archive'

function paintOf(fields: Record<string, unknown>, box = frame(0, 0, 100, 100)) {
  const [node] = readLayers([
    rectangle({ frame: box, style: style({ fills: [fill(fields)] }) })
  ]).children
  return expectDefined(node.fills[0])
}

describe('fills', () => {
  test('keeps a colour’s alpha as the paint’s opacity and ignores the fill’s own opacity', () => {
    // sketchtool 2025.3 draws a colour fill at its colour's alpha whatever its context says.
    expect(paintOf({ color: color(0, 0, 1, 0.4), contextSettings: context(0.5, 2) })).toEqual({
      type: 'SOLID',
      color: { r: 0, g: 0, b: 1, a: 1 },
      opacity: 0.4,
      visible: true,
      blendMode: 'MULTIPLY'
    })
  })

  test('keeps a gradient fill’s own opacity, which sketchtool draws', () => {
    expect(
      paintOf({
        fillType: 1,
        contextSettings: context(0.5),
        gradient: gradient(0, '{0, 0}', '{1, 1}')
      })
    ).toMatchObject({ type: 'GRADIENT_LINEAR', opacity: 0.5 })
  })

  test('runs a linear gradient from `from` to `to`', () => {
    const paint = paintOf({ fillType: 1, gradient: gradient(0, '{0.2, 0.1}', '{0.9, 0.8}') })
    const transform = expectDefined(paint.gradientTransform)
    expect(applyGradientTransform(transform, { x: 0.2, y: 0.1 }).x).toBeCloseTo(0)
    expect(applyGradientTransform(transform, { x: 0.9, y: 0.8 }).x).toBeCloseTo(1)
  })

  test('builds a linear gradient across a line with no height, as the renderer draws one', () => {
    const paint = paintOf(
      { fillType: 1, gradient: gradient(0, '{0, 0.5}', '{1, 0.5}') },
      frame(0, 0, 100, 0)
    )
    const transform = expectDefined(paint.gradientTransform)
    expect(Object.values(transform).every(Number.isFinite)).toBe(true)
  })

  test('turns an angular gradient clockwise from three o’clock about the centre', () => {
    const paint = paintOf(
      { fillType: 1, gradient: gradient(2, '{0.5, 0}', '{0.5, 1}') },
      frame(0, 0, 200, 100)
    )
    const transform = expectDefined(paint.gradientTransform)
    expect(paint.type).toBe('GRADIENT_ANGULAR')
    const start = applyGradientTransform(transform, { x: 1, y: 0.5 })
    expect(start.x).toBeCloseTo(1)
    expect(start.y).toBeCloseTo(0.5)
  })
})

describe('borders and effects', () => {
  test('reads each border position, cap, join, and dash', () => {
    const [node] = readLayers([
      rectangle({
        style: style({
          borders: [0, 1, 2].map((position) => ({
            _class: 'border',
            isEnabled: true,
            fillType: 0,
            color: color(0, 0, 0),
            contextSettings: context(),
            gradient: gradient(0, '{0, 0}', '{1, 1}'),
            position,
            thickness: 4
          })),
          borderOptions: {
            _class: 'borderOptions',
            isEnabled: true,
            dashPattern: [4, 2],
            lineCapStyle: 1,
            lineJoinStyle: 2
          }
        })
      })
    ]).children
    expect(
      node.strokes.map((stroke) => [
        stroke.align,
        stroke.weight,
        stroke.cap,
        stroke.join,
        stroke.dashPattern
      ])
    ).toEqual([
      ['CENTER', 4, 'ROUND', 'BEVEL', [4, 2]],
      ['INSIDE', 4, 'ROUND', 'BEVEL', [4, 2]],
      ['OUTSIDE', 4, 'ROUND', 'BEVEL', [4, 2]]
    ])
  })

  test('reads shadows, and a Gaussian blur at twice its radius, as it spreads in Sketch', () => {
    const shadow = {
      isEnabled: true,
      blurRadius: 10,
      color: color(0, 0, 0, 0.6),
      contextSettings: context(),
      offsetX: 5,
      offsetY: 8,
      spread: 3
    }
    const [node] = readLayers([
      rectangle({
        style: style({
          shadows: [{ _class: 'shadow', ...shadow }],
          innerShadows: [{ _class: 'innerShadow', ...shadow }],
          blur: {
            _class: 'blur',
            isEnabled: true,
            center: '{0.5, 0.5}',
            radius: 10,
            saturation: 1,
            type: 0
          }
        })
      })
    ]).children
    expect(node.effects.map((effect) => [effect.type, effect.radius, effect.spread])).toEqual([
      ['DROP_SHADOW', 10, 3],
      ['INNER_SHADOW', 10, 3],
      ['LAYER_BLUR', 20, 0]
    ])
    expect(node.effects[0].color).toEqual({ r: 0, g: 0, b: 0, a: 0.6 })
  })

  test('reads a 2025 style’s inner shadows from its shadows and its blurs from its list', () => {
    const shadow = (isInnerShadow: boolean) => ({
      _class: 'shadow',
      isEnabled: true,
      isInnerShadow,
      blurRadius: 4,
      color: color(0, 0, 0),
      contextSettings: context(),
      offsetX: 0,
      offsetY: 0,
      spread: 0
    })
    const [node] = readLayers([
      rectangle({
        style: style({
          shadows: [shadow(false), shadow(true)],
          innerShadows: undefined,
          blurs: [
            {
              _class: 'blur',
              isEnabled: true,
              center: '{0.5, 0.5}',
              radius: 3,
              saturation: 1,
              type: 3
            }
          ]
        })
      })
    ]).children
    expect(node.effects.map((effect) => [effect.type, effect.radius])).toEqual([
      ['DROP_SHADOW', 4],
      ['INNER_SHADOW', 4],
      ['BACKGROUND_BLUR', 6]
    ])
  })

  test('reads a layer’s opacity and blend mode', () => {
    const [node] = readLayers([
      rectangle({ style: style({ contextSettings: context(0.5, 17) }) })
    ]).children
    expect(node).toMatchObject({ opacity: 0.5, blendMode: 'LINEAR_DODGE' })
  })
})
