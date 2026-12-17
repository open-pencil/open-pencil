import { describe, expect, test } from 'bun:test'

import { gradientToCSS } from '#dom-css/export/css'
import { gradientFillFromCSS } from '#dom-css/import/gradients'
import { designDocumentToLayers } from '#dom-css/import/scene-graph'
import type { DesignElement } from '#dom-css/types'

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

describe('what is no gradient fill', () => {
  test('a repeating gradient, a direction that is none, and a box without a size', () => {
    expect(gradientFillFromCSS('repeating-linear-gradient(red, blue 10px)', 100, 100)).toBeNull()
    expect(gradientFillFromCSS('linear-gradient(to nowhere, red, blue)', 100, 100)).toBeNull()
    expect(gradientFillFromCSS('linear-gradient(red, blue)', 0, 100)).toBeNull()
    expect(gradientFillFromCSS('url("a.png")', 100, 100)).toBeNull()
  })
})

describe('gradients among an element’s backgrounds', () => {
  function layerOf(style: Record<string, string>) {
    const element: DesignElement = {
      type: 'element',
      tagName: 'div',
      attrs: {},
      computedStyle: { display: 'block', width: '200px', height: '100px', ...style },
      children: []
    }
    const { graph } = designDocumentToLayers({ type: 'document', children: [element] })
    const [layer] = graph.getChildren(graph.getPages()[0].id)
    return layer
  }

  test('stack over the background color, the first layer on top', () => {
    const layer = layerOf({
      'background-color': 'rgb(0, 0, 0)',
      'background-image': 'linear-gradient(red, blue), radial-gradient(lime, black)'
    })
    expect(layer.fills.map((fill) => fill.type)).toEqual([
      'SOLID',
      'GRADIENT_RADIAL',
      'GRADIENT_LINEAR'
    ])
  })

  test('add none when sized as a pattern or clipped to the text', () => {
    const image = { 'background-image': 'linear-gradient(red, blue)' }
    expect(layerOf({ ...image, 'background-size': '10px 10px' }).fills).toEqual([])
    expect(layerOf({ ...image, 'background-clip': 'text' }).fills).toEqual([])
  })
})
