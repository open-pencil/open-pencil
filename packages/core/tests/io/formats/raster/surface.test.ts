import { afterAll, describe, expect, test } from 'bun:test'

import { getCanvasKit } from '@open-pencil/core/canvaskit'
import { SceneGraph, type ColorProfile } from '@open-pencil/scene-graph'
import { expectDefined } from '@open-pencil/test-support/assert'

import { skColorSpace } from '#core/canvas/renderer/colors'
import { SkiaRenderer } from '#core/canvas/renderer/skia'
import { renderNodesToImage, renderNodesToPixels } from '#core/io/formats/raster/render'

const ck = await getCanvasKit()
const renderer = new SkiaRenderer(ck, expectDefined(ck.MakeSurface(1, 1), 'surface'))
afterAll(() => renderer.destroy())

/** A half-transparent ellipse, whose antialiased edge tells premultiplied from straight alpha. */
function ellipseDocument(space: ColorProfile) {
  const graph = new SceneGraph()
  graph.documentColorSpace = space
  const page = graph.getPages()[0]
  const ellipse = graph.createNode('ELLIPSE', page.id, {
    width: 37,
    height: 23,
    opacity: 0.6,
    fills: [{ type: 'SOLID', color: { r: 0.9, g: 0.2, b: 0.4, a: 1 }, opacity: 1, visible: true }]
  })
  return { graph, pageId: page.id, nodeIds: [ellipse.id] }
}

function decodedPNG(png: Uint8Array, space: ColorProfile): Uint8Array {
  const image = expectDefined(ck.MakeImageFromEncoded(png), 'image')
  try {
    const pixels = image.readPixels(0, 0, {
      width: image.width(),
      height: image.height(),
      colorType: ck.ColorType.RGBA_8888,
      alphaType: ck.AlphaType.Unpremul,
      colorSpace: skColorSpace(ck, space)
    })
    if (!(pixels instanceof Uint8Array)) throw new Error('RGBA_8888 reads back as bytes')
    return pixels
  } finally {
    image.delete()
  }
}

describe('layers drawn as pixels', () => {
  for (const space of ['srgb', 'display-p3'] as const) {
    test(`match the PNG export of the same layers in a ${space} document`, () => {
      const { graph, pageId, nodeIds } = ellipseDocument(space)
      const options = { scale: 3 }
      const png = expectDefined(
        renderNodesToImage(ck, renderer, graph, pageId, nodeIds, { ...options, format: 'PNG' }),
        'png'
      )
      const pixels = expectDefined(
        renderNodesToPixels(ck, renderer, graph, pageId, nodeIds, options),
        'pixels'
      )

      expect([pixels.width, pixels.height, pixels.colorSpace]).toEqual([111, 69, space])
      expect(pixels.data).toEqual(decodedPNG(png, space))
    })
  }

  test('are in the profile asked for rather than the document’s', () => {
    const { graph, pageId, nodeIds } = ellipseDocument('display-p3')
    const pixels = expectDefined(
      renderNodesToPixels(ck, renderer, graph, pageId, nodeIds, { scale: 1, colorSpace: 'srgb' }),
      'pixels'
    )
    const png = expectDefined(
      renderNodesToImage(ck, renderer, graph, pageId, nodeIds, {
        scale: 1,
        format: 'PNG',
        colorSpace: 'srgb'
      }),
      'png'
    )

    expect(pixels.colorSpace).toBe('srgb')
    expect(pixels.data).toEqual(decodedPNG(png, 'srgb'))
  })
})
