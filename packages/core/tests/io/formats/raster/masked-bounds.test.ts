import { afterAll, expect, test } from 'bun:test'

import { SkiaRenderer } from '@open-pencil/core/canvas'
import { getCanvasKit } from '@open-pencil/core/canvaskit'
import { renderNodesToImage } from '@open-pencil/core/io/formats/raster'
import { SceneGraph, type Effect } from '@open-pencil/scene-graph'
import { expectDefined } from '@open-pencil/test-support/assert'

const ck = await getCanvasKit()
const renderer = new SkiaRenderer(ck, expectDefined(ck.MakeSurface(1, 1), 'surface'))

afterAll(() => renderer.destroy())

const red = { type: 'SOLID' as const, color: { r: 1, g: 0, b: 0, a: 1 }, opacity: 1, visible: true }
const white = { ...red, color: { r: 1, g: 1, b: 1, a: 1 } }

/** A 1000px tall red list under an 80px ellipse mask, as a list scrolled past its window. */
function scrolledList() {
  const graph = new SceneGraph()
  const page = graph.getPages()[0].id
  const group = graph.createNode('GROUP', page, { x: 0, y: -500, width: 100, height: 1000 })
  graph.createNode('ELLIPSE', group.id, {
    x: 10,
    y: 510,
    width: 80,
    height: 80,
    fills: [red],
    isMask: true,
    maskType: 'ALPHA'
  })
  graph.createNode('RECTANGLE', group.id, { width: 100, height: 1000, fills: [red] })
  return { graph, page, group: group.id }
}

interface MaskedLayer {
  type: 'ELLIPSE' | 'RECTANGLE'
  x: number
  y: number
  size: number
}

function frameHoldingMaskRun(masked: MaskedLayer, maskEffects: Effect[] = []) {
  const graph = new SceneGraph()
  const page = graph.getPages()[0].id
  const frame = graph.createNode('FRAME', page, {
    width: 38,
    height: 38,
    fills: [],
    clipsContent: false
  })
  const group = graph.createNode('GROUP', frame.id, { width: 176, height: 310 })
  graph.createNode('RECTANGLE', group.id, {
    width: 176,
    height: 310,
    fills: [white],
    effects: maskEffects,
    isMask: true,
    maskType: 'ALPHA'
  })
  graph.createNode(masked.type, group.id, {
    x: masked.x,
    y: masked.y,
    width: masked.size,
    height: masked.size,
    fills: [red]
  })
  return { graph, page, frame: frame.id }
}

function exportPixels(graph: SceneGraph, page: string, node: string) {
  const png = expectDefined(
    renderNodesToImage(ck, renderer, graph, page, [node], { scale: 1, format: 'PNG' }),
    'png'
  )
  const image = expectDefined(ck.MakeImageFromEncoded(png), 'image')
  try {
    const width = image.width()
    const height = image.height()
    const pixels = expectDefined(
      image.readPixels(0, 0, {
        width,
        height,
        alphaType: ck.AlphaType.Unpremul,
        colorType: ck.ColorType.RGBA_8888,
        colorSpace: ck.ColorSpace.SRGB
      }),
      'pixels'
    )
    const pixel = (x: number, y: number) => [
      ...pixels.subarray((y * width + x) * 4, (y * width + x + 1) * 4)
    ]
    return { size: [width, height], pixel }
  } finally {
    image.delete()
  }
}

test('a masked PNG export is as big as its mask and follows the mask shape', () => {
  const { graph, page, group } = scrolledList()
  const { size, pixel } = exportPixels(graph, page, group)
  expect(size).toEqual([80, 80])
  expect(pixel(40, 40)).toEqual([255, 0, 0, 255])
  expect(pixel(40, 2)).toEqual([255, 0, 0, 255])
  expect(pixel(2, 2)[3]).toBe(0)
  expect(pixel(77, 77)[3]).toBe(0)
})

test('a frame holding a mask run exports what the mask lets through, not the whole mask', () => {
  const { graph, page, frame } = frameHoldingMaskRun({ type: 'ELLIPSE', x: 100, y: 200, size: 36 })
  const { size, pixel } = exportPixels(graph, page, frame)
  expect(size).toEqual([136, 236])
  expect(pixel(118, 218)).toEqual([255, 0, 0, 255])
  expect(pixel(118, 202)).toEqual([255, 0, 0, 255])
  expect(pixel(101, 201)[3]).toBe(0)
  expect(pixel(134, 234)[3]).toBe(0)
  expect(pixel(10, 10)[3]).toBe(0)
})

test("a frame holding a mask run keeps the layer the mask's blur feathers past the mask", () => {
  const layerBlur: Effect = {
    type: 'LAYER_BLUR',
    color: { r: 0, g: 0, b: 0, a: 0 },
    offset: { x: 0, y: 0 },
    radius: 10,
    spread: 0,
    visible: true
  }
  const { graph, page, frame } = frameHoldingMaskRun(
    { type: 'RECTANGLE', x: 150, y: 280, size: 60 },
    [layerBlur]
  )
  const { size, pixel } = exportPixels(graph, page, frame)
  expect(size).toEqual([186, 320])
  expect(pixel(160, 290)).toEqual([255, 0, 0, 255])
  expect(pixel(180, 290)[0]).toBe(255)
  expect(pixel(180, 290)[3]).toBeGreaterThan(0)
  expect(pixel(180, 290)[3]).toBeLessThan(255)
  expect(pixel(10, 10)[3]).toBe(0)
})
