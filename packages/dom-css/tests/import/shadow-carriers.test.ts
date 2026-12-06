import { describe, expect, test } from 'bun:test'

import { SHADOW_CARRIER_ATTRIBUTE } from '@open-pencil/dom-css/export'
import { designDocumentToSceneGraph } from '@open-pencil/dom-css/scene-graph'
import { firstLayer } from '@open-pencil/test-support/dom-css'

describe('shadow carriers in imported HTML', () => {
  test('fold back into their parent’s effects, blended by their mix-blend-mode', () => {
    const graph = designDocumentToSceneGraph({
      type: 'document',
      children: [
        {
          type: 'element',
          tagName: 'div',
          attrs: {},
          computedStyle: {
            width: '40px',
            height: '20px',
            position: 'relative',
            'box-shadow': '0px 0px 4.3px 0px rgba(0, 0, 0, 0.5)'
          },
          children: [
            {
              type: 'element',
              tagName: 'div',
              attrs: { 'aria-hidden': 'true', [SHADOW_CARRIER_ATTRIBUTE]: 'drop' },
              computedStyle: {
                position: 'absolute',
                'box-shadow': '0px 4px 8.6px 0px rgba(0, 0, 0, 0.5)',
                'mix-blend-mode': 'soft-light'
              },
              children: []
            }
          ]
        }
      ]
    })
    const layer = firstLayer(graph)
    expect(graph.getChildren(layer?.id ?? '')).toEqual([])
    expect(layer?.effects.map((effect) => [effect.radius, effect.blendMode])).toEqual([
      [5, undefined],
      [10, 'SOFT_LIGHT']
    ])
  })

  test('leave out a hidden or transparent carrier, which draws nothing, and never import it as a layer', () => {
    const carrier = (display: Record<string, string>) => ({
      type: 'element' as const,
      tagName: 'div',
      attrs: { 'aria-hidden': 'true', [SHADOW_CARRIER_ATTRIBUTE]: 'drop' },
      computedStyle: {
        position: 'absolute',
        'box-shadow': '0px 0px 8.6px 0px rgba(0, 0, 0, 0.5)',
        'mix-blend-mode': 'multiply',
        ...display
      },
      children: []
    })
    const graph = designDocumentToSceneGraph({
      type: 'document',
      children: [
        {
          type: 'element',
          tagName: 'div',
          attrs: {},
          computedStyle: { width: '40px', height: '20px', position: 'relative' },
          children: [carrier({}), carrier({ display: 'none' }), carrier({ visibility: 'hidden' })]
        },
        {
          type: 'element',
          tagName: 'div',
          attrs: {},
          computedStyle: { width: '40px', height: '20px', position: 'relative' },
          children: [
            carrier({ display: 'none' }),
            carrier({ visibility: 'collapse' }),
            carrier({ opacity: '0' }),
            carrier({ display: 'contents' })
          ]
        }
      ]
    })
    const [shown, hidden] = graph.getChildren(graph.getPages()[0]?.id ?? '')
    expect(shown?.effects.map((effect) => effect.blendMode)).toEqual(['MULTIPLY'])
    expect(hidden?.effects).toEqual([])
    for (const layer of [shown, hidden]) {
      expect(graph.getChildren(layer?.id ?? '')).toEqual([])
    }
  })

  test('fold a translucent carrier’s opacity into its shadow’s alpha', () => {
    const graph = designDocumentToSceneGraph({
      type: 'document',
      children: [
        {
          type: 'element',
          tagName: 'div',
          attrs: {},
          computedStyle: { width: '40px', height: '20px', position: 'relative' },
          children: [
            {
              type: 'element',
              tagName: 'div',
              attrs: { 'aria-hidden': 'true', [SHADOW_CARRIER_ATTRIBUTE]: 'drop' },
              computedStyle: {
                position: 'absolute',
                opacity: '0.5',
                'box-shadow': '0px 0px 8.6px 0px rgba(0, 0, 0, 0.5)',
                'mix-blend-mode': 'multiply'
              },
              children: []
            }
          ]
        }
      ]
    })
    expect(firstLayer(graph)?.effects.map((effect) => effect.color.a)).toEqual([0.25])
  })

  test.each<[string, number[]]>([
    ['50%', [0.25]],
    ['0%', []]
  ])('read a written carrier opacity of %s as a fraction', (opacity, alphas) => {
    const graph = designDocumentToSceneGraph({
      type: 'document',
      children: [
        {
          type: 'element',
          tagName: 'div',
          attrs: {},
          inlineStyle: { width: '40px', height: '20px', position: 'relative' },
          children: [
            {
              type: 'element',
              tagName: 'div',
              attrs: { 'aria-hidden': 'true', [SHADOW_CARRIER_ATTRIBUTE]: 'drop' },
              inlineStyle: {
                position: 'absolute',
                opacity,
                'box-shadow': '0px 0px 8.6px 0px rgba(0, 0, 0, 0.5)',
                'mix-blend-mode': 'multiply'
              },
              children: []
            }
          ]
        }
      ]
    })
    expect(firstLayer(graph)?.effects.map((effect) => effect.color.a)).toEqual(alphas)
  })

  test('keep a carrier that shows again inside a hidden host a visible layer of its own', () => {
    const graph = designDocumentToSceneGraph({
      type: 'document',
      children: [
        {
          type: 'element',
          tagName: 'div',
          attrs: {},
          computedStyle: {
            width: '40px',
            height: '20px',
            position: 'relative',
            visibility: 'hidden'
          },
          children: [
            {
              type: 'element',
              tagName: 'div',
              attrs: { 'aria-hidden': 'true', [SHADOW_CARRIER_ATTRIBUTE]: 'drop' },
              computedStyle: {
                position: 'absolute',
                top: '0px',
                right: '0px',
                bottom: '0px',
                left: '0px',
                visibility: 'visible',
                opacity: '0.5',
                'box-shadow': '0px 0px 8.6px 0px rgba(0, 0, 0, 0.5)',
                'mix-blend-mode': 'multiply'
              },
              children: []
            }
          ]
        }
      ]
    })
    const host = firstLayer(graph)
    const [carrier] = graph.getChildren(host?.id ?? '')
    expect(host?.visible).toBe(true)
    expect(host?.effects).toEqual([])
    expect(carrier?.visible).toBe(true)
    expect(carrier?.opacity).toBe(1)
    expect(carrier?.effects.map(({ blendMode, color }) => [blendMode, color.a])).toEqual([
      ['MULTIPLY', 0.25]
    ])
  })

  test('keep a text element holding a carrier a box that draws the carried shadow', () => {
    const graph = designDocumentToSceneGraph({
      type: 'document',
      children: [
        {
          type: 'element',
          tagName: 'p',
          attrs: {},
          computedStyle: { position: 'absolute', left: '0px', top: '0px', width: '40px' },
          children: [
            { type: 'text', text: 'Hello' },
            {
              type: 'element',
              tagName: 'div',
              attrs: { 'aria-hidden': 'true', [SHADOW_CARRIER_ATTRIBUTE]: 'drop' },
              computedStyle: {
                position: 'absolute',
                'box-shadow': '0px 0px 8.6px 0px rgba(0, 0, 0, 0.5)',
                'mix-blend-mode': 'multiply'
              },
              children: []
            }
          ]
        }
      ]
    })
    const layer = firstLayer(graph)
    expect(layer?.type).toBe('FRAME')
    expect(layer?.effects.map((effect) => effect.blendMode)).toEqual(['MULTIPLY'])
  })

  test('keep the order of carriers, a normal one over a blended one included', () => {
    const carrier = (boxShadow: string, blend: Record<string, string>) => ({
      type: 'element' as const,
      tagName: 'div',
      attrs: { 'aria-hidden': 'true', [SHADOW_CARRIER_ATTRIBUTE]: 'drop' },
      computedStyle: { position: 'absolute', 'box-shadow': boxShadow, ...blend },
      children: []
    })
    const graph = designDocumentToSceneGraph({
      type: 'document',
      children: [
        {
          type: 'element',
          tagName: 'div',
          attrs: {},
          computedStyle: { width: '40px', height: '20px', position: 'relative' },
          children: [
            carrier('0px 0px 8.6px 0px rgba(0, 0, 0, 0.5)', { 'mix-blend-mode': 'multiply' }),
            carrier('0px 0px 17.2px 0px rgba(0, 0, 0, 0.5)', {})
          ]
        }
      ]
    })
    expect(firstLayer(graph)?.effects.map((effect) => [effect.radius, effect.blendMode])).toEqual([
      [10, 'MULTIPLY'],
      [20, 'NORMAL']
    ])
  })

  test.each<[string, string[], [number, string | undefined][]]>([
    [
      'beside a carried shadow',
      ['0px 0px 0px 3px rgb(255, 0, 0)', '0px 2px 4px 0px rgba(0, 0, 0, 0.5)'],
      [
        [3, undefined],
        [0, 'MULTIPLY']
      ]
    ],
    ['carried with its blend', ['', '0px 0px 0px 3px rgb(255, 0, 0)'], [[3, 'MULTIPLY']]]
  ])('keep a ring %s a shadow, not an outside stroke', (_, [own, carried], effects) => {
    const graph = designDocumentToSceneGraph({
      type: 'document',
      children: [
        {
          type: 'element',
          tagName: 'div',
          attrs: {},
          computedStyle: {
            width: '40px',
            height: '20px',
            position: 'relative',
            ...(own && { 'box-shadow': own })
          },
          children: [
            {
              type: 'element',
              tagName: 'div',
              attrs: { 'aria-hidden': 'true', [SHADOW_CARRIER_ATTRIBUTE]: 'drop' },
              computedStyle: {
                position: 'absolute',
                'box-shadow': carried,
                'mix-blend-mode': 'multiply'
              },
              children: []
            }
          ]
        }
      ]
    })
    const layer = firstLayer(graph)
    expect(layer?.strokes).toEqual([])
    const drawn = layer?.effects.map(({ spread, blendMode }): [number, string | undefined] => [
      spread,
      blendMode
    ])
    expect(drawn).toEqual(effects)
  })

  test('keep an element marked with another value, or holding content, as a layer', () => {
    const marked = (value: string, text: string) => ({
      type: 'element' as const,
      tagName: 'div',
      attrs: { [SHADOW_CARRIER_ATTRIBUTE]: value },
      computedStyle: { 'box-shadow': '0px 2px 4px 0px rgba(0, 0, 0, 0.5)' },
      children: text ? [{ type: 'text' as const, text }] : []
    })
    const graph = designDocumentToSceneGraph({
      type: 'document',
      children: [
        {
          type: 'element',
          tagName: 'div',
          attrs: {},
          computedStyle: { width: '100px', height: '60px' },
          children: [marked('drop', 'Hello'), marked('', '')]
        }
      ]
    })
    const layer = firstLayer(graph)
    expect(layer?.effects).toEqual([])
    expect(graph.getChildren(layer?.id ?? '')).toHaveLength(2)
  })
})
