import { beforeAll, describe, expect, test } from 'bun:test'

import { SceneGraph } from '@open-pencil/scene-graph'
import { createSpriteFromAse } from '@open-pencil/sprite'
import { expectDefined } from '@open-pencil/test-support/assert'
import {
  aseFile,
  aseFrame,
  aseImageCel,
  aseLayer,
  rgbaPixels
} from '@open-pencil/test-support/sprite/ase'

import { SkiaRenderer } from '#core/canvas/renderer/skia'
import { getCanvasKit } from '#core/canvaskit'
import { renderNodesToImage } from '#core/io/formats/raster/render'

import { expectRgbaPixels } from './helpers'

let ck: Awaited<ReturnType<typeof getCanvasKit>>

beforeAll(async () => {
  ck = await getCanvasKit()
})

/** A 4 by 2 sprite of two opaque 2 by 2 layers side by side: red on the left, blue on the right. */
function twoLayerSprite() {
  const graph = new SceneGraph()
  const page = expectDefined(graph.getPages()[0], 'page')
  const sprite = createSpriteFromAse(
    graph,
    page.id,
    aseFile({
      width: 4,
      height: 2,
      layers: [aseLayer('Left'), aseLayer('Right')],
      frames: [
        aseFrame([
          aseImageCel(0, 2, 2, rgbaPixels(4, { r: 255, g: 0, b: 0, a: 255 })),
          aseImageCel(1, 2, 2, rgbaPixels(4, { r: 0, g: 0, b: 255, a: 255 }), { x: 2 })
        ])
      ]
    })
  )
  return { graph, page, sprite }
}

/**
 * The alpha of every pixel `ids` cover whole at `scale`, row by row: the pixels on the export's
 * last column and row are only partly inside the sprite.
 */
function coveredAlphas(graph: SceneGraph, pageId: string, ids: string[], scale: number): number[] {
  const surface = expectDefined(ck.MakeSurface(1, 1), 'surface')
  const renderer = new SkiaRenderer(ck, surface)
  try {
    const png = expectDefined(
      renderNodesToImage(ck, renderer, graph, pageId, ids, { scale, format: 'PNG' }),
      'png'
    )
    const image = expectDefined(ck.MakeImageFromEncoded(png), 'image')
    const width = image.width()
    const height = image.height()
    const pixels = expectRgbaPixels(
      image.readPixels(0, 0, {
        alphaType: ck.AlphaType.Unpremul,
        colorType: ck.ColorType.RGBA_8888,
        colorSpace: ck.ColorSpace.SRGB,
        width,
        height
      })
    )
    image.delete()
    const covered = { width: Math.floor(4 * scale), height: Math.floor(2 * scale) }
    expect(covered.width).toBeLessThan(width)
    return Array.from({ length: covered.width * covered.height }, (_, index) => {
      const pixel = Math.floor(index / covered.width) * width + (index % covered.width)
      return pixels[pixel * 4 + 3] ?? 0
    })
  } finally {
    surface.dispose()
  }
}

describe('sprites on the canvas', () => {
  // At 1.3 the layers meet at 2.6 pixels, inside a pixel both of them partly cover.
  const SCALE = 1.3

  test('a sprite draws its layers as one image, with no seam where they meet', () => {
    const { graph, page, sprite } = twoLayerSprite()
    const alphas = coveredAlphas(graph, page.id, [sprite.id], SCALE)
    expect(alphas).toEqual(Array.from({ length: 10 }, () => 255))
  })

  test('sprite layers drawn on their own meet without a seam too', () => {
    const { graph, page, sprite } = twoLayerSprite()
    const layers = graph.getChildren(sprite.id).map((layer) => layer.id)
    const alphas = coveredAlphas(graph, page.id, layers, SCALE)
    expect(alphas).toEqual(Array.from({ length: 10 }, () => 255))
  })

  test('a sprite draws again when one of its layers changes', () => {
    const { graph, page, sprite } = twoLayerSprite()
    const surface = expectDefined(ck.MakeSurface(1, 1), 'surface')
    const renderer = new SkiaRenderer(ck, surface)
    try {
      const drawn = () =>
        expectDefined(
          renderNodesToImage(ck, renderer, graph, page.id, [sprite.id], {
            scale: 1,
            format: 'PNG'
          }),
          'png'
        )
      const before = drawn()
      const left = expectDefined(graph.getChildren(sprite.id)[0], 'left')
      graph.updateNode(left.id, { visible: false })
      expect(drawn()).not.toEqual(before)
    } finally {
      surface.dispose()
    }
  })
})
