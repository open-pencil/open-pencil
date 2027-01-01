import { expect, test } from 'bun:test'

import { testRenderer } from '#core-tests/canvas/helpers'
import { decodePNG, surfacePixels } from '#core-tests/helpers/pixels'

import { getCanvasKit } from '@open-pencil/core/canvaskit'
import { renderNodesToSVG } from '@open-pencil/core/io/formats/svg'
import { SceneGraph, type SceneNode } from '@open-pencil/scene-graph'
import { parseDataURL } from '@open-pencil/scene-graph/images'
import type { Scene3d, Transform3d } from '@open-pencil/scene-graph/transform3d'
import { expectDefined } from '@open-pencil/test-support/assert'
import { solid } from '@open-pencil/test-support/paints'

import { drawingExport } from '#core/canvas/images/exporting'
import { layerPicture } from '#core/io/formats/raster/layer-picture'
import { withCanvasOutlines } from '#core/io/formats/svg/canvas-outlines'

const ck = await getCanvasKit()
const TURNED: Transform3d = {
  type: 'FIXED_ORDER',
  translateZ: 0,
  rotateX: 0,
  rotateY: 60,
  rotateZ: 0,
  backfaceVisible: true,
  visible: true
}

/** A red card turned 60° in a frame at 30, 20, seen from `perspective`; negative has none. */
function card(perspective: number, fields: Partial<SceneNode> = {}) {
  const graph = new SceneGraph()
  const pageId = graph.getPages()[0].id
  const scene3d: Scene3d = {
    perspective,
    perspectiveOrigin: null,
    preserve3d: false,
    visible: true
  }
  const frame = graph.createNode('FRAME', pageId, {
    x: 30,
    y: 20,
    width: 200,
    height: 100,
    fills: [],
    scene3d
  })
  const layer = graph.createNode('RECTANGLE', frame.id, {
    name: 'card',
    x: 50,
    width: 100,
    height: 100,
    fills: [solid(1, 0, 0)],
    transform3d: TURNED,
    ...fields
  })
  const svg = (id: string, layerIds = false) =>
    withCanvasOutlines(graph, [id], async (services) =>
      expectDefined(
        renderNodesToSVG(graph, pageId, [id], { xmlDeclaration: false, layerIds, ...services }),
        'SVG'
      )
    )
  return { graph, pageId, frame, layer, svg }
}

test('an SVG keeps a turn without perspective as shapes, squeezed by its transform', async () => {
  const { frame, layer, svg } = card(-1)
  const whole = await svg(frame.id)
  expect(whole).not.toContain('<image')
  expect(whole).toContain('matrix(0.5')
  // By itself, the layer is exported as wide as it is drawn.
  expect(await svg(layer.id)).toContain('width="50" height="100"')
})

test('an SVG holds a layer in perspective as a picture, where the page draws it', async () => {
  const { graph, frame, layer, svg } = card(400, { blendMode: 'MULTIPLY', opacity: 0.5 })
  const whole = await svg(frame.id, true)
  const image = expectDefined(/<image[^>]*>/.exec(whole)?.[0], 'image')
  expect(image).toContain('id="card"')
  // The picture is faded already, and blends with what the SVG draws under it.
  expect(image).toContain('mix-blend-mode: multiply')
  expect(image).not.toContain('opacity')
  const { bounds } = expectDefined(layerPicture(testRenderer(ck), graph, layer, 'srgb'), 'picture')
  expect(image).toContain(`x="${Math.round(bounds.minX * 100) / 100}"`)
  const href = expectDefined(/href="([^"]*)"/.exec(image)?.[1], 'href')
  const pixels = decodePNG(ck, expectDefined(parseDataURL(href), 'data URL').bytes)
  expect(pixels.at(pixels.width / 2, pixels.height / 2)).toEqual([255, 0, 0, 128])
})

test('an SVG holds layers that cover one another by depth as one picture', async () => {
  const { graph, frame, svg } = card(-1)
  const space = { ...expectDefined(frame.scene3d, 'scene'), preserve3d: true }
  graph.updateNode(frame.id, { scene3d: space, fills: [solid(0, 0, 1)], opacity: 0.5 })
  const image = expectDefined(/<image[^>]*>/.exec(await svg(frame.id))?.[0], 'image')
  const href = expectDefined(/href="([^"]*)"/.exec(image)?.[1], 'href')
  const pixels = decodePNG(ck, expectDefined(parseDataURL(href), 'data URL').bytes)
  // The card's right half is behind the frame, and the space leaves the frame's opacity out.
  expect(pixels.at(190, 100)).toEqual([255, 0, 0, 255])
  expect(pixels.at(210, 100)).toEqual([0, 0, 255, 255])
})

test('without a renderer, an SVG draws perspective as nearly as a transform can', () => {
  const { graph, pageId, frame } = card(400)
  const svg = expectDefined(renderNodesToSVG(graph, pageId, [frame.id]), 'SVG')
  expect(svg).not.toContain('<image')
  expect(svg).toContain('matrix(0.5')
})

test('an export draws the picture it has of a layer in place of the layer', () => {
  const { graph, pageId, layer } = card(400)
  const renderer = testRenderer(ck, 230, 120)
  const picture = expectDefined(layerPicture(renderer, graph, layer, 'srgb'), 'picture')
  const image = expectDefined(ck.MakeImageFromEncoded(picture.data), 'image')
  const canvas = renderer.surface.getCanvas()
  const pictures = new Map([[layer.id, { image, bounds: picture.bounds }]])
  const exporting = { canvas, rasterPixelsPerDeviceUnit: 1, pictures }
  canvas.clear(ck.TRANSPARENT)
  // The layer is blue by now, so the red is its picture's.
  graph.updateNode(layer.id, { fills: [solid(0, 0, 1)] })
  drawingExport(renderer.images, exporting, () =>
    renderer.renderSceneToCanvas(canvas, graph, pageId)
  )
  image.delete()
  const drawn = surfacePixels(ck, renderer.surface)
  expect(drawn.at(130, 70)).toEqual([255, 0, 0, 255])
  expect(drawn.at(95, 70)[3]).toBe(0)
})
