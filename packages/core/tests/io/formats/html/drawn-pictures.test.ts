import { afterAll, describe, expect, test } from 'bun:test'

import { SkiaRenderer } from '@open-pencil/core/canvas'
import { getCanvasKit } from '@open-pencil/core/canvaskit'
import { renderNodesToImage } from '@open-pencil/core/io/formats/raster'
import { createSVGNodes } from '@open-pencil/core/io/formats/svg'
import { SceneGraph } from '@open-pencil/scene-graph'
import { expectDefined } from '@open-pencil/test-support/assert'

import { readHTMLDocument } from '#core/io/formats/html/import'

const ck = await getCanvasKit()
const renderer = new SkiaRenderer(ck, expectDefined(ck.MakeSurface(1, 1), 'surface'))

afterAll(() => renderer.destroy())

const encode = (svg: string) => new TextEncoder().encode(svg)

/** The page's first layer as drawn at 1x: a pixel reader by its RGBA, in layer coordinates. */
function drawn(graph: SceneGraph) {
  const page = graph.getPages()[0].id
  const [layer] = graph.getChildren(page)
  const png = renderNodesToImage(ck, renderer, graph, page, [layer.id], { scale: 1, format: 'PNG' })
  const image = expectDefined(ck.MakeImageFromEncoded(expectDefined(png, 'png')), 'image')
  try {
    const width = image.width()
    const pixels = expectDefined(
      image.readPixels(0, 0, {
        width,
        height: image.height(),
        colorType: ck.ColorType.RGBA_8888,
        alphaType: ck.AlphaType.Unpremul,
        colorSpace: ck.ColorSpace.SRGB
      }),
      'pixels'
    )
    return (x: number, y: number) =>
      Array.from(pixels.subarray((y * width + x) * 4, (y * width + x) * 4 + 4))
  } finally {
    image.delete()
  }
}

const RED = [255, 0, 0, 255]
const WHITE = [255, 255, 255, 255]

describe('imported pictures as drawn', () => {
  test('a repeated SVG background draws its copies in step with its position', async () => {
    const dot = `<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"><circle cx="5" cy="5" r="4" fill="#f00"/></svg>`
    const { graph } = await readHTMLDocument(
      `<style>body { margin: 0 } i { display: block; width: 100px; height: 30px; background: #fff url(dot.svg) 5px 0 }</style><i></i>`,
      { readAsset: async (path) => (path === 'dot.svg' ? encode(dot) : null) }
    )
    const pixel = drawn(graph)

    // Copies centred on x 10, 20, …, and the one before it on x 0, half of it showing.
    expect(pixel(10, 5)).toEqual(RED)
    expect(pixel(50, 25)).toEqual(RED)
    expect(pixel(1, 5)).toEqual(RED)
    expect(pixel(5, 5)).toEqual(WHITE)
  })

  test('a mask that slices its SVG picture shows the background only within that picture', async () => {
    const wide =
      "<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 20 10' preserveAspectRatio='xMidYMid slice'><rect width='20' height='10'/></svg>"
    const { graph } = await readHTMLDocument(
      `<style>body { margin: 0 }</style><i style="display: block; width: 40px; height: 20px; background: #f00; mask: url(wide.svg) no-repeat 0 0 / 10px 10px"></i>`,
      { readAsset: async (path) => (path === 'wide.svg' ? encode(wide) : null) }
    )
    const pixel = drawn(graph)

    // The 20 by 10 picture covers its 10px square, centred; what it crops past x 10 stays hidden.
    expect(pixel(5, 5)).toEqual(RED)
    expect(pixel(12, 5)[3]).toBe(0)
  })

  test('a nested SVG draws only where both its clip path and its viewport let it', () => {
    const graph = new SceneGraph()
    createSVGNodes(
      graph,
      graph.getPages()[0].id,
      `<svg width="60" height="20" xmlns="http://www.w3.org/2000/svg">
        <clipPath id="c"><rect x="0" width="25" height="20"/></clipPath>
        <svg x="10" width="30" height="20" clip-path="url(#c)"><rect width="50" height="20" fill="#f00"/></svg>
      </svg>`,
      { transparentFrame: true }
    )
    const pixel = drawn(graph)

    // The rectangle runs from x 10 to 60; the viewport keeps 10 to 40, the clip path 0 to 25.
    expect(pixel(15, 10)).toEqual(RED)
    expect(pixel(5, 10)[3]).toBe(0)
    expect(pixel(30, 10)[3]).toBe(0)
    expect(pixel(45, 10)[3]).toBe(0)
  })
})
