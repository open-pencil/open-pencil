import { afterAll, describe, expect, test } from 'bun:test'

import { createOffscreenRenderer } from '@open-pencil/core/canvas'
import { getCanvasKit } from '@open-pencil/core/canvaskit'
import { renderNodesToPixels } from '@open-pencil/core/io/formats/raster'
import { createSVGNodes } from '@open-pencil/core/io/formats/svg'
import { SceneGraph } from '@open-pencil/scene-graph'
import { expectDefined } from '@open-pencil/test-support/assert'

import { readHTMLDocument } from '#core/io/formats/html/import'

const ck = await getCanvasKit()
const renderer = expectDefined(await createOffscreenRenderer(ck), 'renderer')

afterAll(() => renderer.destroy())

const encode = (svg: string) => new TextEncoder().encode(svg)

/** The page's first layer as drawn at 1x: a reader of its RGBA by pixel, in layer coordinates. */
function drawn(graph: SceneGraph) {
  const page = graph.getPages()[0].id
  const [layer] = graph.getChildren(page)
  const { width, data } = expectDefined(
    renderNodesToPixels(ck, renderer, graph, page, [layer.id], { scale: 1, colorSpace: 'srgb' }),
    'pixels'
  )
  return (x: number, y: number) =>
    Array.from(data.subarray((y * width + x) * 4, (y * width + x) * 4 + 4))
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

    // The 20 by 10 picture covers its 10px square, top to bottom, which fitting it would not;
    // what it crops past x 10 stays hidden.
    expect(pixel(5, 5)).toEqual(RED)
    expect(pixel(5, 1)).toEqual(RED)
    expect(pixel(12, 5)[3]).toBe(0)
  })

  test('a nested SVG draws only where both its clip path and its viewport let it', () => {
    const graph = new SceneGraph()
    createSVGNodes(
      graph,
      graph.getPages()[0].id,
      `<svg width="60" height="40" xmlns="http://www.w3.org/2000/svg">
        <clipPath id="c"><rect width="60" height="20"/></clipPath>
        <svg x="10" width="30" height="40" clip-path="url(#c)"><rect width="50" height="40" fill="#f00"/></svg>
      </svg>`,
      { transparentFrame: true }
    )
    const pixel = drawn(graph)

    // The rectangle covers x 10 to 60 and all 40px down; the clip path keeps the top 20px, the
    // viewport x 10 to 40.
    expect(pixel(20, 10)).toEqual(RED)
    expect(pixel(20, 30)[3]).toBe(0)
    expect(pixel(50, 10)[3]).toBe(0)
  })
})
