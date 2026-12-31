import { describe, expect, test } from 'bun:test'

import { sceneNodeToDesignDocument } from '#dom-css/export/projection'
import type { DesignElement } from '#dom-css/types'

import { SceneGraph, type Fill, type SceneNode } from '@open-pencil/scene-graph'
import { colorToFill } from '@open-pencil/scene-graph/color'

const PICTURE: Fill = {
  ...colorToFill('#000000'),
  type: 'IMAGE',
  imageHash: 'photo',
  imageScaleMode: 'FILL'
}
/** The header of a PNG 40 pixels wide and 20 high. */
const PNG = new Uint8Array([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52,
  0x00, 0x00, 0x00, 0x28, 0x00, 0x00, 0x00, 0x14, 0x08, 0x06, 0x00, 0x00, 0x00
])
/** The middle half of the picture across, and all of it down. */
const CROP: Fill = {
  ...PICTURE,
  imageScaleMode: 'CROP',
  imageTransform: { m00: 0.5, m01: 0, m02: 0.25, m10: 0, m11: 1, m12: 0 }
}

/** A layer painted with `fill`, projected as preview does. */
function projected(fill: Fill, options: { holds?: boolean; layer?: Partial<SceneNode> } = {}) {
  const graph = new SceneGraph()
  graph.images.set('photo', PNG)
  const layer = graph.createNode('RECTANGLE', graph.getPages()[0].id, {
    width: 100,
    height: 50,
    ...(options.holds && { type: 'FRAME' }),
    fills: [fill],
    ...options.layer
  })
  if (options.holds) graph.createNode('RECTANGLE', layer.id, { width: 10, height: 10 })
  const [element] = sceneNodeToDesignDocument(graph, layer.id, {
    canvasMetrics: { autoLineHeight: () => undefined }
  }).children
  if (element?.type !== 'element') throw new Error('Expected an element')
  return element
}

const styleOf = (element: DesignElement) => element.inlineStyle ?? {}

describe('pictures', () => {
  test('a crop places the whole picture so its window fills the layer', () => {
    const element = projected(CROP)
    expect(element.tagName).toBe('div')
    expect(styleOf(element)).toMatchObject({ overflow: 'hidden', isolation: 'isolate' })
    const [image] = element.children
    if (image?.type !== 'element') throw new Error('Expected the picture')
    expect(image.tagName).toBe('img')
    expect(image.inlineStyle).toMatchObject({
      position: 'absolute',
      'z-index': '-1',
      left: '-50%',
      top: '0%',
      width: '200%',
      height: '100%'
    })
  })

  test('a mirrored crop is a matrix over the layer', () => {
    const [image] = projected({
      ...CROP,
      imageTransform: { m00: -1, m01: 0, m02: 1, m10: 0, m11: 1, m12: 0 }
    }).children
    if (image?.type !== 'element') throw new Error('Expected the picture')
    expect(image.inlineStyle?.transform).toBe('translate(100%, 0%) matrix(-1, 0, 0, 1, 0, 0)')
  })

  test('a crop of the whole picture stays an image element', () => {
    const whole = { m00: 1, m01: 0, m02: 0, m10: 0, m11: 1, m12: 0 }
    expect(projected({ ...CROP, imageTransform: whole }).tagName).toBe('img')
  })

  test('a layer with children draws its picture behind them, placed as its fill is', () => {
    const background = (fill: Fill) => styleOf(projected(fill, { holds: true }))
    expect(background(PICTURE)).toMatchObject({
      'background-size': 'cover',
      'background-repeat': 'no-repeat'
    })
    expect(background({ ...PICTURE, imageScaleMode: 'FIT' })['background-size']).toBe('contain')
    expect(background(CROP)).toMatchObject({
      'background-size': '100% 100%',
      'background-repeat': 'no-repeat'
    })
  })

  test('a background fades and turns as its fill does, at the size the turned picture takes', () => {
    const background = (fill: Partial<Fill>) => {
      const style = styleOf(projected({ ...PICTURE, ...fill }, { holds: true }))
      return { image: decodeURIComponent(style['background-image'] ?? ''), style }
    }
    const faded = background({ opacity: 0.5 })
    expect(faded.image).toContain('opacity="0.5"')
    expect(faded.style).not.toHaveProperty('opacity')
    const turned = background({ imageRotation: 90, imageScaleMode: 'TILE', scale: 2 })
    expect(turned.image).toContain('matrix(0 1 -1 0 20 0)')
    expect(turned.style['background-size']).toBe('40px 80px')
  })

  test('a cropped background holds the crop, turned ones too, as an SVG of the layer', () => {
    const image = (fill: Fill) =>
      decodeURIComponent(styleOf(projected(fill, { holds: true }))['background-image'] ?? '')
    // Twice as wide as the layer and starting half a layer to its left.
    expect(image(CROP)).toContain('viewBox="0 0 100 50"')
    expect(image(CROP)).toContain('matrix(2 0 0 1 -50 0)')
    const turned = { m00: 0, m01: 1, m02: 0, m10: -1, m11: 0, m12: 1 }
    expect(image({ ...CROP, imageTransform: turned })).toContain('matrix(0 0.5 -2 0 100 0)')
    // A picture shown whole needs no SVG.
    const whole = { m00: 1, m01: 0, m02: 0, m10: 0, m11: 1, m12: 0 }
    expect(image({ ...CROP, imageTransform: whole })).toStartWith("url('data:image/png")
  })

  test('a background carries no double quote, which JSX would escape inside a Tailwind class', () => {
    const image = styleOf(projected(PICTURE, { holds: true }))['background-image']
    expect(image).toStartWith("url('data:image/png;base64,")
    expect(image).not.toContain('"')
  })

  test('a stroke on a picture outlines it inside, across, or outside its edge', () => {
    const offset = (align: 'INSIDE' | 'CENTER' | 'OUTSIDE') => {
      const stroke = { ...colorToFill('#FF0000'), type: 'SOLID' as const, weight: 4 }
      const style = styleOf(projected(CROP, { layer: { strokes: [{ ...stroke, align }] } }))
      expect(style).not.toHaveProperty('border')
      expect(style.outline).toBe('4px solid #FF0000')
      return style['outline-offset']
    }
    expect([offset('INSIDE'), offset('CENTER'), offset('OUTSIDE')]).toEqual(['-4px', '-2px', '0px'])
  })
})

test('a picture’s outline follows the variable its stroke weight is bound to', () => {
  const graph = new SceneGraph()
  graph.images.set('photo', PNG)
  const { id: collectionId, defaultModeId } = graph.createCollection('Sizes')
  const line = graph.createVariable('line', 'FLOAT', collectionId, 4)
  const layer = graph.createNode('RECTANGLE', graph.getPages()[0].id, {
    fills: [PICTURE],
    strokes: [{ ...colorToFill('#FF0000'), type: 'SOLID', weight: 4, align: 'CENTER' }]
  })
  graph.bindVariable(layer.id, 'strokeWeight', line.id)
  const [element] = sceneNodeToDesignDocument(graph, layer.id, {
    tokens: true,
    canvasMetrics: { autoLineHeight: () => undefined }
  }).children
  if (element?.type !== 'element') throw new Error('Expected an element')
  expect(defaultModeId).toBeTruthy()
  expect(element.inlineStyle?.outline).toStartWith('var(--')
  expect(element.inlineStyle?.['outline-offset']).toMatch(/^calc\(var\(--.+\) \* -0\.5\)$/)
})

describe('paint order', () => {
  /** The `position` of each child of an auto layout frame. */
  function positions(frame: Partial<SceneNode>, children: Partial<SceneNode>[]) {
    const graph = new SceneGraph()
    const parent = graph.createNode('FRAME', graph.getPages()[0].id, {
      layoutMode: 'VERTICAL',
      ...frame
    })
    for (const child of children)
      graph.createNode('RECTANGLE', parent.id, { width: 20, height: 20, ...child })
    const [element] = sceneNodeToDesignDocument(graph, parent.id).children
    if (element?.type !== 'element') throw new Error('Expected an element')
    return element.children.map((child) =>
      child.type === 'element' ? child.inlineStyle?.position : undefined
    )
  }

  test('a layer in the flow stays above one placed out of it before it', () => {
    expect(positions({}, [{}, { layoutPositioning: 'ABSOLUTE' }, {}])).toEqual([
      undefined,
      'absolute',
      'relative'
    ])
    expect(positions({}, [{}, { layoutPositioning: 'ABSOLUTE', visible: false }, {}])).toEqual([
      undefined,
      undefined
    ])
  })

  test('a layer stays above the one a negative gap lays it over', () => {
    expect(positions({ itemSpacing: -8 }, [{}, {}])).toEqual([undefined, 'relative'])
    expect(positions({ itemSpacing: 8 }, [{}, {}])).toEqual([undefined, undefined])
  })
})

describe('several fills on a layer without children', () => {
  const COLOR = colorToFill('#ff0000')

  test('a picture over a color draws both as backgrounds', () => {
    const element = projected(COLOR, { layer: { fills: [COLOR, PICTURE] } })
    expect(element.tagName).toBe('div')
    expect(styleOf(element)['background-color']).toBe('#FF0000')
    expect(styleOf(element)['background-image']).toStartWith('url(')
  })

  test('a hidden fill leaves the picture beside it as the element itself', () => {
    const hidden = { ...COLOR, visible: false }
    expect(projected(COLOR, { layer: { fills: [hidden, PICTURE] } }).tagName).toBe('img')
  })

  test('a hidden picture draws nothing', () => {
    const element = projected({ ...PICTURE, visible: false })
    expect(element.tagName).toBe('div')
    expect(styleOf(element)['background-image']).toBeUndefined()
  })
})

test('a frame that draws its first child on top stacks overlapping children in reverse', () => {
  const graph = new SceneGraph()
  const frame = graph.createNode('FRAME', graph.getPages()[0].id, {
    layoutMode: 'VERTICAL',
    itemReverseZIndex: true
  })
  for (const layoutPositioning of ['AUTO', 'AUTO', 'ABSOLUTE'] as const)
    graph.createNode('RECTANGLE', frame.id, { width: 20, height: 20, layoutPositioning })
  const [element] = sceneNodeToDesignDocument(graph, frame.id).children
  if (element?.type !== 'element') throw new Error('Expected an element')
  expect(styleOf(element).isolation).toBe('isolate')
  expect(
    element.children.map((child) =>
      child.type === 'element' ? styleOf(child)['z-index'] : undefined
    )
  ).toEqual(['2', '1', undefined])
})

test('an unread picture keeps its address over imported backgrounds, until another replaces it', () => {
  const graph = new SceneGraph()
  graph.images.set('photo', PNG)
  const fills = [colorToFill('#ff0000'), PICTURE]
  const layer = graph.createNode('RECTANGLE', graph.getPages()[0].id, {
    width: 20,
    height: 20,
    fills,
    pluginData: [{ pluginId: 'open-pencil-dom-css', key: 'image-source-url', value: 'a.png' }]
  })
  const exported = () => {
    const [element] = sceneNodeToDesignDocument(graph, layer.id).children
    if (element?.type !== 'element') throw new Error('Expected an element')
    return element
  }
  expect(exported()).toMatchObject({ tagName: 'img', attrs: { src: 'a.png' } })
  graph.updateNode(layer.id, { fills: [...fills] })
  expect(exported().tagName).toBe('div')
  expect(exported().attrs).not.toHaveProperty('src')
})
