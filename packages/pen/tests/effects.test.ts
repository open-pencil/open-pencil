import { describe, expect, test } from 'bun:test'

import type { PenNode } from '@open-pencil/pen'
import { hasInstanceOverride, syncInstance } from '@open-pencil/scene-graph/instances'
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

  test('shows a drop shadow behind a layer that holds a bare outline', () => {
    const shadowBehind = (child: Partial<PenNode>, paints: Partial<PenNode> = {}) =>
      getNodeOrThrow(
        parseDocument([
          {
            id: 'card',
            type: 'frame',
            layout: 'none',
            width: 100,
            height: 80,
            effect: { type: 'shadow', blur: 10 },
            ...paints,
            children: [{ id: 'child', type: 'rectangle', width: 40, height: 40, ...child }]
          }
        ]),
        'card'
      ).effects[0]?.showShadowBehindNode
    const outline = { stroke: '#CC0000', strokeWidth: 4 }
    expect(shadowBehind(outline)).toBe(true)
    expect(shadowBehind({ ...outline, enabled: false })).toBe(false)
    expect(shadowBehind({ ...outline, opacity: 0 })).toBe(false)
    expect(shadowBehind({ fill: '#3366FF55' })).toBe(false)
    expect(shadowBehind(outline, { fill: '#3366FF55' })).toBe(false)
  })

  test('settles the shadow of an instance by the paints it overrides', () => {
    const graph = parseDocument([
      {
        id: 'shape',
        type: 'frame',
        reusable: true,
        width: 100,
        height: 80,
        stroke: '#CC0000',
        strokeWidth: 4,
        effect: { type: 'shadow', blur: 10 }
      },
      { id: 'same', type: 'ref', ref: 'shape' },
      { id: 'filled', type: 'ref', ref: 'shape', fill: '#3366FF55' }
    ])
    expect(getNodeOrThrow(graph, 'same').effects[0]?.showShadowBehindNode).toBe(true)
    expect(hasInstanceOverride(graph, 'same', 'effects')).toBe(false)
    expect(getNodeOrThrow(graph, 'filled').effects[0]?.showShadowBehindNode).toBe(false)
    expect(hasInstanceOverride(graph, 'filled', 'effects')).toBe(false)

    // The instance claims no effects of its own, so it takes a new shadow from its component.
    const { effects } = getNodeOrThrow(graph, 'shape')
    graph.updateNode('shape', { effects: effects.map((effect) => ({ ...effect, radius: 20 })) })
    syncInstance(graph, 'filled')
    expect(getNodeOrThrow(graph, 'filled').effects[0]?.radius).toBe(20)
  })

  test('skips shader effects', () => {
    expect(effectsOf({ type: 'shader', url: './fx.glsl' })).toEqual([])
  })
})
