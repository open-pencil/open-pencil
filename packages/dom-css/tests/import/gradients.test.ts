import { describe, expect, test } from 'bun:test'

import { gradientToCSS } from '#dom-css/export/css'
import { gradientFillFromCSS } from '#dom-css/import/gradients'
import { designDocumentToLayers, placeBackgroundPictures } from '#dom-css/import/scene-graph'
import type { DesignElement } from '#dom-css/types'

import type { Fill } from '@open-pencil/scene-graph'

/** A CSS gradient read over a box and written back as CSS over the same box. */
function reread(css: string, width: number, height: number): string | null {
  const fill = gradientFillFromCSS(css, width, height)
  return fill ? (gradientToCSS(fill, width, height, 'srgb') ?? null) : null
}

describe('a CSS linear gradient as a fill', () => {
  test('runs down without a direction, and along an angle with one', () => {
    expect(reread('linear-gradient(red, blue)', 200, 100)).toBe(
      'linear-gradient(180deg, #FF0000 0%, #0000FF 100%)'
    )
    expect(reread('linear-gradient(90deg, rgb(255, 255, 255), rgb(165, 243, 252))', 200, 100)).toBe(
      'linear-gradient(90deg, #FFFFFF 0%, #A5F3FC 100%)'
    )
  })

  test('points at a corner so that the other diagonal is one color', () => {
    // 180° less the angle of the diagonal of a 320 × 268 box.
    expect(reread('linear-gradient(to right bottom, red, blue)', 320, 268)).toBe(
      'linear-gradient(140.054deg, #FF0000 0%, #0000FF 100%)'
    )
    expect(reread('linear-gradient(to top left in oklab, red, blue)', 200, 100)).toBe(
      'linear-gradient(333.435deg, #FF0000 0%, #0000FF 100%)'
    )
  })

  test('places stops by length and past the line’s ends, and spreads the unplaced evenly', () => {
    // The 45° line of a 200 × 100 box is 212.13px long, so 20px is 9.428% of it.
    expect(reread('linear-gradient(45deg, red 20px, lime, blue 120%)', 200, 100)).toBe(
      'linear-gradient(45deg, #FF0000 9.428%, #00FF00 64.714%, #0000FF 120%)'
    )
    // The line grows to hold the stop past its end, so the others fall at shares of 120%.
    const fill = gradientFillFromCSS('linear-gradient(45deg, red 20px, lime, blue 120%)', 200, 100)
    expect(fill?.gradientStops?.map((stop) => Number(stop.position.toFixed(4)))).toEqual([
      0.0786, 0.5393, 1
    ])
  })

  test('reads a color in any notation, and one stop at two positions as two', () => {
    const fill = gradientFillFromCSS(
      'linear-gradient(90deg, oklch(0.585 0.233 277.117) 0% 50%, transparent)',
      100,
      100
    )
    expect(fill?.gradientStops?.map((stop) => stop.position)).toEqual([0, 0.5, 1])
    expect(fill?.gradientStops?.at(2)?.color.a).toBe(0)
  })
})

describe('a CSS radial gradient as a fill', () => {
  test('is an ellipse to the farthest corner about the centre by default', () => {
    expect(reread('radial-gradient(red, blue)', 200, 100)).toBe(
      'radial-gradient(70.711% 70.711% at 50% 50%, #FF0000 0%, #0000FF 100%)'
    )
  })

  test('measures a circle and a size keyword from where it is', () => {
    // From 20% 20% of a 364 × 255 box the farthest corner is 355.5px away.
    expect(reread('radial-gradient(circle at 20% 20%, red, blue)', 364, 255)).toBe(
      'radial-gradient(97.678% 139.43% at 20% 20%, #FF0000 0%, #0000FF 100%)'
    )
    expect(reread('radial-gradient(closest-side at 50px 50px, red, blue)', 200, 100)).toBe(
      'radial-gradient(25% 50% at 25% 50%, #FF0000 0%, #0000FF 100%)'
    )
    expect(reread('radial-gradient(40px 20px at center, red, blue)', 200, 100)).toBe(
      'radial-gradient(20% 20% at 50% 50%, #FF0000 0%, #0000FF 100%)'
    )
  })
})

describe('a CSS conic gradient as a fill', () => {
  test('starts at the top, or where it is turned to, about its point', () => {
    expect(reread('conic-gradient(red, lime, red)', 100, 70)).toBe(
      'conic-gradient(from 0deg at 50% 50%, #FF0000 0%, #00FF00 50%, #FF0000 100%)'
    )
    expect(
      reread('conic-gradient(from 90deg at 25% 75%, red 0deg, blue 180deg, red)', 100, 100)
    ).toBe('conic-gradient(from 90deg at 25% 75%, #FF0000 0%, #0000FF 50%, #FF0000 100%)')
  })
})

describe('how a gradient is written', () => {
  test('the color space it blends in may come before what shapes it', () => {
    expect(reread('linear-gradient(in oklab to right, red, blue)', 200, 100)).toBe(
      reread('linear-gradient(to right in oklab, red, blue)', 200, 100)
    )
    expect(reread('linear-gradient(in oklch longer hue 90deg, red, blue)', 200, 100)).toBe(
      'linear-gradient(90deg, #FF0000 0%, #0000FF 100%)'
    )
    expect(reread('radial-gradient(in oklab circle at 20% 20%, red, blue)', 364, 255)).toBe(
      reread('radial-gradient(circle at 20% 20%, red, blue)', 364, 255)
    )
  })

  test('a position names its axes by keyword in either order', () => {
    expect(reread('radial-gradient(at center left, red, blue)', 200, 100)).toBe(
      reread('radial-gradient(at left center, red, blue)', 200, 100)
    )
    expect(reread('conic-gradient(at bottom right, red, blue)', 200, 100)).toBe(
      'conic-gradient(from 0deg at 100% 100%, #FF0000 0%, #0000FF 100%)'
    )
    expect(gradientFillFromCSS('radial-gradient(at left right, red, blue)', 200, 100)).toBeNull()
  })

  test('a stop before the start of a gradient that cannot stretch leaves its blend at the start', () => {
    // Halfway from red at -50% to blue at 50%.
    const radial = gradientFillFromCSS('radial-gradient(circle 50px, red -50%, blue 50%)', 200, 100)
    expect(radial?.gradientStops).toEqual([
      { position: 0, color: { r: 0.5, g: 0, b: 0.5, a: 1 } },
      { position: 0.5, color: { r: 0, g: 0, b: 1, a: 1 } }
    ])
    const conic = gradientFillFromCSS('conic-gradient(red 50%, blue 150%)', 100, 100)
    expect(conic?.gradientStops).toEqual([
      { position: 0.5, color: { r: 1, g: 0, b: 0, a: 1 } },
      { position: 1, color: { r: 0.5, g: 0, b: 0.5, a: 1 } }
    ])
  })
})

describe('a gradient at its limits', () => {
  test('one cut where a color fades out keeps the color’s hue', () => {
    const fill = gradientFillFromCSS(
      'radial-gradient(circle 50px, red -50%, transparent 50%)',
      200,
      100
    )
    expect(fill?.gradientStops?.at(0)).toEqual({ position: 0, color: { r: 1, g: 0, b: 0, a: 0.5 } })
  })

  test('a radial gradient with no size is its last color', () => {
    for (const css of [
      'radial-gradient(circle 0px at center, red, blue)',
      'radial-gradient(closest-side at left top, red, blue)',
      'radial-gradient(ellipse closest-side at left center, red, blue)'
    ]) {
      expect(gradientFillFromCSS(css, 200, 100)).toMatchObject({
        type: 'SOLID',
        color: { r: 0, g: 0, b: 1 }
      })
    }
  })
})

describe('what is no gradient fill', () => {
  test('a repeating gradient, a direction that is none, and a box without a size', () => {
    expect(gradientFillFromCSS('repeating-linear-gradient(red, blue 10px)', 100, 100)).toBeNull()
    expect(gradientFillFromCSS('linear-gradient(to nowhere, red, blue)', 100, 100)).toBeNull()
    expect(gradientFillFromCSS('linear-gradient(red, blue)', 0, 100)).toBeNull()
    expect(gradientFillFromCSS('url("a.png")', 100, 100)).toBeNull()
  })
})

describe('gradients among an element’s backgrounds', () => {
  // The smallest PNG header a reader takes for a picture: signature, then a 1×1 IHDR.
  const PNG = new Uint8Array([
    0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52, 0, 0, 0, 1,
    0, 0, 0, 1, 8, 6, 0, 0, 0
  ])

  /** An element's layer once its backgrounds are placed, at `size` when layout gave it one. */
  function layerOf(
    style: Record<string, string>,
    extra: Partial<DesignElement> = {},
    size?: { width: number; height: number }
  ) {
    const element: DesignElement = {
      type: 'element',
      tagName: 'div',
      attrs: {},
      computedStyle: { display: 'block', width: '200px', height: '100px', ...style },
      children: [],
      ...extra
    }
    const { graph, backgroundPictures } = designDocumentToLayers({
      type: 'document',
      children: [element]
    })
    const [layer] = graph.getChildren(graph.getPages()[0].id)
    if (size) graph.updateNode(layer.id, size)
    placeBackgroundPictures(graph, backgroundPictures)
    return { graph, layer: graph.getNode(layer.id) ?? layer }
  }

  const css = (fill: Fill | undefined, width: number, height: number) =>
    fill && gradientToCSS(fill, width, height, 'srgb')

  test('stack over the background color, the first layer on top', () => {
    const { layer } = layerOf({
      'background-color': 'rgb(0, 0, 0)',
      'background-image': 'linear-gradient(red, blue), radial-gradient(lime, black)'
    })
    expect(layer.fills.map((fill) => fill.type)).toEqual([
      'SOLID',
      'GRADIENT_RADIAL',
      'GRADIENT_LINEAR'
    ])
  })

  test('are read for the size their layer ends up with', () => {
    const image = { 'background-image': 'linear-gradient(90deg, red 20px, blue)' }
    const { layer } = layerOf(image, {}, { width: 400, height: 100 })
    expect(css(layer.fills.at(0), 400, 100)).toBe(
      'linear-gradient(90deg, #FF0000 5%, #0000FF 100%)'
    )
  })

  test('cover their box at any size that is its own', () => {
    const image = {
      'background-image': 'linear-gradient(red, blue)',
      'background-repeat': 'no-repeat'
    }
    for (const size of ['auto', 'auto auto', 'contain', 'cover', '100%', '100% 100%']) {
      const { layer } = layerOf({ ...image, 'background-size': size })
      expect(layer.fills.map((fill) => fill.type)).toEqual(['GRADIENT_LINEAR'])
    }
  })

  test('paint the box their origin and clip name, as a layer of their own', () => {
    const { graph, layer } = layerOf({
      'background-image': 'linear-gradient(90deg, red, blue)',
      'background-origin': 'content-box',
      'background-clip': 'content-box',
      'background-repeat': 'no-repeat',
      padding: '20px',
      'padding-top': '20px',
      'padding-right': '20px',
      'padding-bottom': '20px',
      'padding-left': '20px',
      'box-sizing': 'border-box'
    })
    expect(layer.fills).toEqual([])
    const [placed] = graph.getChildren(layer.id)
    expect(placed).toMatchObject({ x: 20, y: 20, width: 160, height: 60 })
    expect(css(placed.fills.at(0), 160, 60)).toBe(
      'linear-gradient(90deg, #FF0000 0%, #0000FF 100%)'
    )
  })

  test('stay above a picture listed after them', () => {
    const url = 'https://site.example.test/photo.png'
    const { layer } = layerOf(
      {
        'background-image': `linear-gradient(red, blue), url("${url}")`,
        'background-size': '100% 100%',
        'background-repeat': 'no-repeat'
      },
      { backgroundImages: [{ url, bytes: PNG, contentType: 'image/png' }] }
    )
    expect(layer.fills.map((fill) => fill.type)).toEqual(['IMAGE', 'GRADIENT_LINEAR'])
  })

  test('fill their box along a side left auto, having no proportions of their own', () => {
    const { graph, layer } = layerOf({
      'background-image': 'linear-gradient(red, blue)',
      'background-size': '50% auto',
      'background-repeat': 'no-repeat'
    })
    expect(graph.getChildren(layer.id).at(0)).toMatchObject({ width: 100, height: 100 })
  })

  test('are read whatever box they would be nothing in', () => {
    // In a box of one pixel its nearest side is no distance away.
    const { layer } = layerOf({
      'background-image': 'radial-gradient(circle closest-side at 1px 1px, red, blue)',
      'background-repeat': 'no-repeat'
    })
    expect(layer.fills.map((fill) => fill.type)).toEqual(['GRADIENT_RADIAL'])
  })

  test('stay under the picture an image shows, with its other backgrounds', () => {
    const { graph, layer } = layerOf(
      { 'background-image': 'linear-gradient(red, blue)', 'background-color': 'rgb(0, 0, 0)' },
      {
        tagName: 'img',
        attrs: { src: 'photo.png' },
        image: { url: 'https://site.example.test/photo.png', bytes: PNG, contentType: 'image/png' }
      }
    )
    expect(layer.fills.map((fill) => fill.type)).toEqual(['SOLID', 'GRADIENT_LINEAR', 'IMAGE'])
    expect(graph.getChildren(layer.id)).toEqual([])
  })

  test('are placed by a keyword on the axis it names', () => {
    const placed = (position: string) => {
      const { graph, layer } = layerOf({
        'background-image': 'linear-gradient(red, blue)',
        'background-size': '50px 20px',
        'background-repeat': 'no-repeat',
        'background-position': position
      })
      const [at] = graph.getChildren(layer.id)
      return { x: at.x, y: at.y }
    }
    expect(placed('top right')).toEqual({ x: 150, y: 0 })
    expect(placed('right top')).toEqual({ x: 150, y: 0 })
    expect(placed('bottom')).toEqual({ x: 75, y: 80 })
    expect(placed('left')).toEqual({ x: 0, y: 40 })
    // An edge with an offset from it, in any order, and the middle of the axis none names.
    expect(placed('bottom 10px right 20px')).toEqual({ x: 130, y: 70 })
    expect(placed('left 10px top')).toEqual({ x: 10, y: 0 })
    expect(placed('right 10% center')).toEqual({ x: 135, y: 40 })
    // An offset this cannot read leaves the picture at its edge.
    expect(placed('left calc(10px + 5%) top')).toEqual({ x: 0, y: 0 })
  })

  test('leave out artwork, which is a layer, on an element that shows a picture', () => {
    const url = 'https://site.example.test/mark.svg'
    const markup =
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 20 10"><rect width="20" height="10"/></svg>'
    const { graph, layer } = layerOf(
      {
        'background-image': `url("${url}")`,
        'background-size': '100% 100%',
        'background-repeat': 'no-repeat'
      },
      {
        tagName: 'img',
        attrs: { src: 'photo.png' },
        image: { url: 'https://site.example.test/photo.png', bytes: PNG, contentType: 'image/png' },
        backgroundImages: [
          { url, bytes: new TextEncoder().encode(markup), contentType: 'image/svg+xml' }
        ]
      }
    )
    expect(layer.fills.map((fill) => fill.type)).toEqual(['IMAGE'])
    expect(graph.getChildren(layer.id)).toEqual([])
  })

  test('keep their layer’s corners where a picture below makes them a layer', () => {
    const url = 'https://site.example.test/mark.png'
    const { graph, layer } = layerOf(
      {
        'background-image': `linear-gradient(red, blue), url("${url}")`,
        'background-size': 'auto, 10px 10px',
        'background-repeat': 'no-repeat',
        'border-radius': '12px',
        'border-top-left-radius': '12px',
        'border-top-right-radius': '12px',
        'border-bottom-right-radius': '12px',
        'border-bottom-left-radius': '12px'
      },
      { backgroundImages: [{ url, bytes: PNG, contentType: 'image/png' }] }
    )
    const [outline, gradient] = graph.getChildren(layer.id)
    expect(graph.getChildren(outline.id).at(0)).toMatchObject({ width: 10, height: 10 })
    expect(gradient.fills.map((fill) => fill.type)).toEqual(['GRADIENT_LINEAR'])
    expect(gradient).toMatchObject({ width: 200, height: 100, cornerRadius: 12 })
  })

  /** Longhand radii as a computed style gives them. */
  const rounded = (radius: string) => ({
    'border-top-left-radius': radius,
    'border-top-right-radius': radius,
    'border-bottom-right-radius': radius,
    'border-bottom-left-radius': radius
  })

  test('are cut, over part of a rounded element, to its outline', () => {
    const part = {
      'background-image': 'linear-gradient(red, blue)',
      'background-size': '50px 50px',
      'background-repeat': 'no-repeat'
    }
    // Near a corner without touching the sides that meet there.
    const near = layerOf({ ...part, 'background-position': '5px 5px', ...rounded('20px') })
    const [outline] = near.graph.getChildren(near.layer.id)
    expect(outline).toMatchObject({ width: 200, height: 100, cornerRadius: 20, clipsContent: true })
    expect(near.graph.getChildren(outline.id).at(0)).toMatchObject({
      x: 5,
      y: 5,
      width: 50,
      height: 50
    })
    // A radius past half the box draws at half of it.
    const pill = layerOf({ ...part, ...rounded('100px') })
    expect(pill.graph.getChildren(pill.layer.id).at(0)?.cornerRadius).toBe(50)
  })

  test('are cut to a box inside the border by its corners there', () => {
    const padding = {
      'padding-top': '8px',
      'padding-right': '8px',
      'padding-bottom': '8px',
      'padding-left': '8px'
    }
    const { graph, layer } = layerOf({
      'background-image': 'linear-gradient(red, blue)',
      'background-size': '10px 10px',
      'background-clip': 'content-box',
      'box-sizing': 'border-box',
      ...padding,
      ...rounded('20px')
    })
    expect(graph.getChildren(layer.id).at(0)).toMatchObject({
      x: 8,
      y: 8,
      width: 184,
      height: 84,
      cornerRadius: 12
    })
  })

  test('repeat as a pattern cut to their layer’s corners', () => {
    const { graph, layer } = layerOf({
      'background-image': 'linear-gradient(red, blue)',
      'background-size': '10px 10px',
      'border-radius': '12px',
      'border-top-left-radius': '12px',
      'border-top-right-radius': '12px',
      'border-bottom-right-radius': '12px',
      'border-bottom-left-radius': '12px'
    })
    expect(graph.getChildren(layer.id).at(0)?.cornerRadius).toBe(layer.cornerRadius)
    expect(layer.cornerRadius).toBe(12)
  })

  test('repeat as a pattern when sized smaller than their box', () => {
    const { graph, layer } = layerOf({
      'background-image': 'linear-gradient(red, blue)',
      'background-size': '10px 10px'
    })
    expect(layer.fills).toEqual([])
    const [frame] = graph.getChildren(layer.id)
    const [pattern] = graph.getChildren(frame.id)
    expect(pattern.fills.map((fill) => fill.type)).toEqual(['PATTERN'])
    const [copy] = graph.getChildren(pattern.id)
    expect(copy).toMatchObject({ width: 10, height: 10 })
    expect(copy.fills.map((fill) => fill.type)).toEqual(['GRADIENT_LINEAR'])
  })

  test('add nothing to the box when clipped to the text', () => {
    const { graph, layer } = layerOf({
      'background-image': 'linear-gradient(red, blue)',
      'background-clip': 'text'
    })
    expect(layer.fills).toEqual([])
    expect(graph.getChildren(layer.id)).toEqual([])
  })
})
