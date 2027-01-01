import { afterAll, expect, test } from 'bun:test'

import { SkiaRenderer } from '@open-pencil/core/canvas'
import { getCanvasKit } from '@open-pencil/core/canvaskit'
import { renderNodesToImage } from '@open-pencil/core/io/formats/raster'
import { SceneGraph } from '@open-pencil/scene-graph'
import { colorToFill } from '@open-pencil/scene-graph/color'
import { expectDefined } from '@open-pencil/test-support/assert'

const ck = await getCanvasKit()
const renderer = new SkiaRenderer(ck, expectDefined(ck.MakeSurface(1, 1), 'surface'))
afterAll(() => renderer.destroy())

test.each(['SECTION', 'COMPONENT_SET'] as const)('a %s rounds each corner by its own', (type) => {
  const graph = new SceneGraph()
  const pageId = graph.getPages()[0].id
  const layer = graph.createNode(type, pageId, {
    width: 40,
    height: 40,
    fills: [colorToFill('#ff0000')],
    independentCorners: true,
    topLeftRadius: 16,
    bottomRightRadius: 16
  })
  const png = expectDefined(
    renderNodesToImage(ck, renderer, graph, pageId, [layer.id], { scale: 1, format: 'PNG' }),
    'png'
  )
  const image = expectDefined(ck.MakeImageFromEncoded(png), 'image')
  const alphaAt = (x: number, y: number) =>
    expectDefined(
      image.readPixels(x, y, {
        alphaType: ck.AlphaType.Unpremul,
        colorType: ck.ColorType.RGBA_8888,
        colorSpace: ck.ColorSpace.SRGB,
        width: 1,
        height: 1
      }),
      'pixel'
    )[3]
  const corners = [alphaAt(1, 1), alphaAt(38, 1), alphaAt(38, 38), alphaAt(1, 38)]
  image.delete()
  expect(corners).toEqual([0, 255, 0, 255])
})
