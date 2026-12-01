import { describe, expect, test } from 'bun:test'

import { expectDefined } from '@open-pencil/test-support/assert'

import {
  color,
  fill,
  frame,
  group,
  layer,
  readLayers,
  rectangle,
  shapePath,
  sharedStyle,
  style,
  swatch
} from './helpers/archive'

const red = style({ fills: [fill()] })

describe('placement', () => {
  test('keeps the upright frame and turns clockwise where Sketch turns counter-clockwise', () => {
    const [node] = readLayers([
      rectangle({ frame: frame(50, 80, 100, 40), rotation: 30, isFlippedHorizontal: true })
    ]).children
    expect(node).toMatchObject({ x: 50, y: 80, width: 100, height: 40, rotation: -30, flipX: true })
  })
})

describe('resizing constraints', () => {
  test('reads which edges a layer is pinned to and which sizes are fixed', () => {
    // Bits: right 1, width 2, left 4, bottom 8, height 16, top 32; a cleared bit pins or fixes.
    const { children } = readLayers(
      [63, 63 & ~4 & ~1, 63 & ~2 & ~16, 63 & ~1 & ~32].map((resizingConstraint) =>
        rectangle({ resizingConstraint })
      )
    )
    expect(children.map((node) => [node.horizontalConstraint, node.verticalConstraint])).toEqual([
      ['SCALE', 'SCALE'],
      ['STRETCH', 'SCALE'],
      ['CENTER', 'CENTER'],
      ['MAX', 'MIN']
    ])
  })
})

describe('frames', () => {
  test('reads an artboard as a frame that clips, its background under its fills', () => {
    const [node] = readLayers([
      layer('artboard', {
        layers: [],
        hasBackgroundColor: true,
        backgroundColor: color(0, 0, 1, 0.5)
      })
    ]).children
    expect(node.type).toBe('FRAME')
    expect(node.clipsContent).toBe(true)
    expect(node.fills).toEqual([
      { type: 'SOLID', color: { r: 0, g: 0, b: 1, a: 1 }, opacity: 0.5, visible: true }
    ])
  })

  test('moves a fill’s colour variable and its style link along when the background goes under it', () => {
    const brand = color(1, 0, 0)
    const fills = style({ fills: [fill({ color: { ...brand, swatchID: 'brand' } })] })
    const { graph, children } = readLayers(
      [
        layer('artboard', {
          layers: [],
          hasBackgroundColor: true,
          backgroundColor: color(1, 1, 1),
          sharedStyleID: 'card',
          style: fills
        })
      ],
      {
        swatches: [swatch('brand', 'Brand', brand)],
        layerStyles: [sharedStyle('card', 'Card', fills)]
      }
    )
    const [node] = children
    expect(node.fills.map((paint) => paint.color.g)).toEqual([1, 0])
    expect(node.boundVariables['fills/0/color']).toBeUndefined()
    expect(graph.variables.get(node.boundVariables['fills/1/color'] ?? '')?.name).toBe('Brand')
    expect(node.fillStyleId).toBeNull()
  })

  test('reads a 2025 frame, which shows what overflows only with clipping behaviour 2', () => {
    const { children } = readLayers([
      group([], { groupBehavior: 1, clippingBehavior: 0 }),
      group([], { groupBehavior: 1, clippingBehavior: 1 }),
      group([], { groupBehavior: 1, clippingBehavior: 2 }),
      group([], { groupBehavior: 0 })
    ])
    expect(children.map((node) => [node.type, node.clipsContent])).toEqual([
      ['FRAME', true],
      ['FRAME', true],
      ['FRAME', false],
      ['GROUP', false]
    ])
  })

  test('reads a 2025 frame’s corners, one radius for all or four from the top left', () => {
    const corners = (radii: number[]) =>
      group([], {
        groupBehavior: 1,
        style: style({ corners: { _class: 'MSImmutableStyleCorners', radii } })
      })
    const [all, each] = readLayers([corners([12]), corners([10, 30, 50, 70])]).children
    expect(all).toMatchObject({ cornerRadius: 12, independentCorners: false })
    expect(each).toMatchObject({
      topLeftRadius: 10,
      topRightRadius: 30,
      bottomRightRadius: 50,
      bottomLeftRadius: 70,
      independentCorners: true
    })
  })
})

describe('shapes', () => {
  test('reads a rectangle’s corner radii from its points, top left first', () => {
    const [node] = readLayers([
      rectangle({
        points: [0, 20, 40, 60].map((cornerRadius, index) => ({
          _class: 'curvePoint',
          cornerRadius,
          curveMode: 1,
          hasCurveFrom: false,
          hasCurveTo: false,
          point: ['{0, 0}', '{1, 0}', '{1, 1}', '{0, 1}'][index]
        }))
      })
    ]).children
    expect(node).toMatchObject({
      type: 'RECTANGLE',
      topLeftRadius: 0,
      topRightRadius: 20,
      bottomRightRadius: 40,
      bottomLeftRadius: 60
    })
  })

  test('reads a path’s points and handles in its box', () => {
    const [node] = readLayers([
      shapePath({
        frame: frame(0, 0, 200, 100),
        isClosed: false,
        points: [
          {
            _class: 'curvePoint',
            cornerRadius: 0,
            curveMode: 2,
            hasCurveFrom: true,
            hasCurveTo: false,
            point: '{0, 1}',
            curveFrom: '{0.25, 0}',
            curveTo: '{0, 1}'
          },
          {
            _class: 'curvePoint',
            cornerRadius: 0,
            curveMode: 2,
            hasCurveFrom: false,
            hasCurveTo: true,
            point: '{1, 1}',
            curveFrom: '{1, 1}',
            curveTo: '{0.75, 0}'
          }
        ]
      })
    ]).children
    const network = expectDefined(node.vectorNetwork)
    expect(network.vertices).toEqual([
      { x: 0, y: 100 },
      { x: 200, y: 100 }
    ])
    expect(network.segments).toEqual([
      { start: 0, end: 1, tangentStart: { x: 50, y: -100 }, tangentEnd: { x: -50, y: -100 } }
    ])
    expect(network.regions).toEqual([])
  })

  test('joins a shape group’s shapes that combine with no operation into one path', () => {
    const [node] = readLayers([
      layer('shapeGroup', {
        frame: frame(10, 10, 100, 100),
        style: style({ fills: [fill()], windingRule: 1 }),
        layers: [
          shapePath({ frame: frame(0, 0, 100, 100) }),
          shapePath({ frame: frame(25, 25, 50, 50) })
        ]
      })
    ]).children
    const network = expectDefined(node.vectorNetwork)
    expect(node.type).toBe('VECTOR')
    expect(network.vertices.slice(4, 5)).toEqual([{ x: 25, y: 25 }])
    expect(network.regions).toEqual([
      {
        windingRule: 'EVENODD',
        loops: [
          [0, 1, 2, 3],
          [4, 5, 6, 7]
        ]
      }
    ])
  })

  test('combines a shape group’s layers in order, wrapping what came before a new operation', () => {
    const { graph, children } = readLayers([
      layer('shapeGroup', {
        style: red,
        layers: [
          shapePath({ name: 'a' }),
          shapePath({ name: 'b', booleanOperation: 1 }),
          shapePath({ name: 'c', booleanOperation: 1 }),
          shapePath({ name: 'd', booleanOperation: 2 })
        ]
      })
    ])
    const [root] = children
    expect(root).toMatchObject({ type: 'BOOLEAN_OPERATION', booleanOperation: 'INTERSECT' })
    const [inner, d] = graph.getChildren(root.id)
    expect(inner).toMatchObject({ type: 'BOOLEAN_OPERATION', booleanOperation: 'SUBTRACT' })
    expect(graph.getChildren(inner.id).map((node) => node.name)).toEqual(['a', 'b', 'c'])
    expect(d.name).toBe('d')
  })
})

describe('masks', () => {
  test('groups a mask with the layers it clips until one breaks the chain', () => {
    const { graph, children } = readLayers([
      rectangle({ name: 'mask', hasClippingMask: true, clippingMaskMode: 1 }),
      rectangle({ name: 'clipped' }),
      rectangle({ name: 'free', shouldBreakMaskChain: true })
    ])
    expect(children.map((node) => [node.type, node.name])).toEqual([
      ['GROUP', 'mask'],
      ['RECTANGLE', 'free']
    ])
    const masked = graph.getChildren(children[0].id)
    expect(masked.map((node) => [node.name, node.isMask, node.maskType])).toEqual([
      ['mask', true, 'ALPHA'],
      ['clipped', false, 'ALPHA']
    ])
  })

  test('draws a mask’s own paint beneath what it clips, as Sketch does', () => {
    const { children } = readLayers([
      rectangle({ name: 'mask', hasClippingMask: true, style: red }),
      rectangle({ name: 'clipped' })
    ])
    expect(children.map((node) => [node.name, node.isMask, node.fills.length])).toEqual([
      ['mask', false, 1],
      ['mask', true, 1],
      ['clipped', false, 0]
    ])
  })
})

describe('bitmaps', () => {
  test('draws a bitmap’s image stretched to its frame, with its corner radii', () => {
    const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47])
    const { graph, children } = readLayers(
      [
        layer('bitmap', {
          image: { _class: 'MSJSONFileReference', _ref_class: 'MSImageData', _ref: 'images/a.png' },
          topLeftCornerRadius: 8
        })
      ],
      { files: { 'images/a.png': png } }
    )
    const [image] = children[0].fills
    expect(image).toMatchObject({ type: 'IMAGE', imageScaleMode: 'CROP' })
    expect(graph.images.get(expectDefined(image.imageHash))).toEqual(png)
    expect(children[0].topLeftRadius).toBe(8)
  })
})
