import { describe, expect, test } from 'bun:test'

import { expectDefined } from '@open-pencil/test-support/assert'

import {
  color,
  fill,
  font,
  frame,
  gradient,
  layer,
  readLayers,
  rectangle,
  sharedStyle,
  style,
  swatch,
  text
} from './helpers/archive'

const red = style({ fills: [fill({ color: color(1, 0, 0) })] })
const shadow = {
  _class: 'shadow',
  isEnabled: true,
  blurRadius: 4,
  color: color(0, 0, 0, 0.5),
  contextSettings: { _class: 'graphicsContextSettings', blendMode: 0, opacity: 1 },
  offsetX: 0,
  offsetY: 2,
  spread: 0
}

describe('shared styles', () => {
  test('makes a paint style and an effect style of a layer style and links the layers using it', () => {
    const value = style({ fills: [fill({ color: color(1, 0, 0) })], shadows: [shadow] })
    const { graph, children } = readLayers([rectangle({ sharedStyleID: 'card', style: value })], {
      layerStyles: [sharedStyle('card', 'Surfaces/Card', value)]
    })
    const [node] = children
    const fillStyle = graph.getSharedStyleNode(expectDefined(node.fillStyleId), 'FILL')
    const effectStyle = graph.getSharedStyleNode(expectDefined(node.effectStyleId), 'EFFECT')
    expect(fillStyle?.name).toBe('Surfaces/Card')
    expect(effectStyle?.effects).toEqual(node.effects)
  })

  test('leaves a layer out of step with its style unlinked, so it keeps what it shows', () => {
    const { children } = readLayers([rectangle({ sharedStyleID: 'card', style: red })], {
      layerStyles: [
        sharedStyle('card', 'Card', style({ fills: [fill({ color: color(0, 0, 1) })] }))
      ]
    })
    expect(children[0].fillStyleId).toBeNull()
  })

  const gradientStyle = (type: number, from: string, to: string) =>
    style({ fills: [fill({ fillType: 1, gradient: gradient(type, from, to, 1) })] })
  const readWide = (value: ReturnType<typeof style>) =>
    readLayers([rectangle({ frame: frame(0, 0, 200, 100), sharedStyleID: 'look', style: value })], {
      layerStyles: [sharedStyle('look', 'Look', value)]
    })

  test('links a layer of any shape to a top-to-bottom gradient style, taking its fills', () => {
    const { graph, children } = readWide(gradientStyle(0, '{0.5, 0}', '{0.5, 1}'))
    const [node] = children
    const shared = graph.getSharedStyleNode(expectDefined(node.fillStyleId), 'FILL')
    expect(node.fills).toEqual(expectDefined(shared).fills)
  })

  test('keeps a radial gradient its own on a layer whose shape the style would change', () => {
    const value = gradientStyle(1, '{0.5, 0.5}', '{1, 0.5}')
    const [node] = readWide(value).children
    const [own] = readLayers([rectangle({ frame: frame(0, 0, 200, 100), style: value })]).children
    expect(node.fillStyleId).toBeNull()
    expect(node.fills).toEqual(own.fills)
  })

  test('makes a text style of a shared text style and links the text using it', () => {
    const attributes = font('SFPro-Regular', 17)
    const { graph, children } = readLayers([text('Body', attributes, { sharedStyleID: 'body' })], {
      textStyles: [
        sharedStyle(
          'body',
          'Body',
          style({ textStyle: { _class: 'textStyle', encodedAttributes: attributes } })
        )
      ]
    })
    const textStyle = graph.getSharedStyleNode(expectDefined(children[0].textStyleId), 'TEXT')
    expect(textStyle).toMatchObject({ name: 'Body', fontSize: 17 })
  })
})

describe('colour variables', () => {
  test('makes a colour variable of each swatch and binds the colours that name it', () => {
    const brand = color(0, 0.4, 1)
    const named = { ...brand, swatchID: 'brand' }
    const { graph, children } = readLayers(
      [
        rectangle({ style: style({ fills: [fill({ color: named })] }) }),
        text('Hi', font('SFPro-Regular', 12, { MSAttributedStringColorAttribute: named }))
      ],
      { swatches: [swatch('brand', 'Brand/Primary', brand)] }
    )
    const [shape, label] = children
    const variable = expectDefined(graph.variables.get(shape.boundVariables['fills/0/color']))
    expect(variable).toMatchObject({ name: 'Brand/Primary', type: 'COLOR' })
    expect(label.boundVariables['fills/0/color']).toBe(variable.id)
  })
})

describe('masks', () => {
  test('clips an outline mask to its shape whatever it paints', () => {
    const { graph, children } = readLayers([
      layer('rectangle', {
        isClosed: true,
        edited: false,
        fixedRadius: 0,
        points: [],
        hasClippingMask: true,
        clippingMaskMode: 0
      }),
      rectangle({ name: 'clipped' })
    ])
    expect(children[0].isMask).toBe(true)
    expect(children[0].fills).toEqual([
      { type: 'SOLID', color: { r: 0, g: 0, b: 0, a: 1 }, opacity: 1, visible: true }
    ])
    expect(graph.getChildren(children[0].parentId ?? '').length).toBe(2)
  })
})
