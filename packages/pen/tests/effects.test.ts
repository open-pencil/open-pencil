import { describe, expect, test } from 'bun:test'

import type { PenNode } from '@open-pencil/pen'
import { expectDefined, getNodeOrThrow } from '@open-pencil/test-support/assert'

import { parseDocument } from './helpers/document'

function effectsOf(effect: PenNode['effect'], paints: Partial<PenNode> = {}) {
  return getNodeOrThrow(
    parseDocument([{ id: 'shape', type: 'rectangle', width: 100, height: 80, effect, ...paints }]),
    'shape'
  ).effects
}

describe('parsePenFile — effects', () => {
  test('reads layer and background blurs', () => {
    expect(
      effectsOf([
        { type: 'blur', radius: 8 },
        { type: 'background_blur', radius: 4 }
      ]).map((effect) => [effect.type, effect.radius])
    ).toEqual([
      ['LAYER_BLUR', 8],
      ['BACKGROUND_BLUR', 4]
    ])
  })

  test('reads inner and outer shadows', () => {
    const [outer, inner] = effectsOf([
      { type: 'shadow', offset: { x: 6, y: 8 }, blur: 10, color: '#00000080' },
      { type: 'shadow', shadowType: 'inner', offset: { x: 4, y: 4 }, blur: 6, enabled: false }
    ])
    expect(outer).toMatchObject({
      type: 'DROP_SHADOW',
      offset: { x: 6, y: 8 },
      radius: 10,
      visible: true
    })
    expect(expectDefined(outer).color.a).toBeCloseTo(128 / 255)
    expect(inner).toMatchObject({ type: 'INNER_SHADOW', radius: 6, visible: false })
  })

  // Measured on pen.dev 2.21: a translucent fill shows what is behind the layer and not its shadow,
  // which still shows inside a bare outline.
  test('shows a drop shadow behind its layer only inside a bare outline', () => {
    const outline = { stroke: '#CC0000', strokeWidth: 4 }
    const shadowBehind = (paints: Partial<PenNode>) =>
      effectsOf({ type: 'shadow', blur: 10 }, paints)[0]?.showShadowBehindNode
    expect(shadowBehind({ fill: '#3366FF55' })).toBe(false)
    expect(shadowBehind({ fill: '#3366FF55', ...outline })).toBe(false)
    expect(shadowBehind(outline)).toBe(true)
  })

  test('skips shader effects', () => {
    expect(effectsOf({ type: 'shader', url: './fx.glsl' })).toEqual([])
  })
})
