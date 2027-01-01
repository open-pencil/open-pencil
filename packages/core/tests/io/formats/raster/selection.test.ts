import { expect, test } from 'bun:test'

import { SkiaRenderer } from '@open-pencil/core/canvas'
import { getCanvasKit } from '@open-pencil/core/canvaskit'
import {
  createCanvasKitRasterCodec,
  headlessRenderNodes,
  renderNodesToImage
} from '@open-pencil/core/io/formats/raster'
import { renderNodesToSVG } from '@open-pencil/core/io/formats/svg'
import { SceneGraph, type Effect } from '@open-pencil/scene-graph'
import { getWorldHandles } from '@open-pencil/scene-graph/coordinate'
import type { Vector } from '@open-pencil/scene-graph/primitives'
import { expectDefined } from '@open-pencil/test-support/assert'

const ck = await getCanvasKit()

function solidFill(r: number, g: number, b: number) {
  return [{ type: 'SOLID' as const, color: { r, g, b, a: 1 }, opacity: 1, visible: true }]
}

function exportedRgba(graph: SceneGraph, pageId: string, nodeIds: string | string[]) {
  const surface = expectDefined(ck.MakeSurface(1, 1), 'surface')
  const renderer = new SkiaRenderer(ck, surface)
  try {
    const png = expectDefined(
      renderNodesToImage(ck, renderer, graph, pageId, [nodeIds].flat(), {
        scale: 1,
        format: 'PNG'
      }),
      'png'
    )
    const image = expectDefined(ck.MakeImageFromEncoded(png), 'image')
    const width = image.width()
    const pixels = expectDefined(
      image.readPixels(0, 0, {
        alphaType: ck.AlphaType.Unpremul,
        colorType: ck.ColorType.RGBA_8888,
        colorSpace: ck.ColorSpace.SRGB,
        width,
        height: image.height()
      }),
      'pixels'
    )
    image.delete()
    return (x: number, y: number) => {
      const offset = (y * width + x) * 4
      return Array.from(pixels.subarray(offset, offset + 4))
    }
  } finally {
    renderer.destroy()
  }
}

function frameOverNeighbour(
  frameBlend: 'PASS_THROUGH' | 'MULTIPLY',
  childBlend: 'NORMAL' | 'MULTIPLY',
  frameEffects: Effect[] = []
) {
  const graph = new SceneGraph()
  const page = graph.getPages()[0]
  graph.createNode('RECTANGLE', page.id, {
    x: 0,
    y: 0,
    width: 40,
    height: 40,
    fills: solidFill(0, 0, 1)
  })
  const frame = graph.createNode('FRAME', page.id, {
    x: 20,
    y: 20,
    width: 40,
    height: 40,
    fills: [],
    blendMode: frameBlend,
    effects: frameEffects
  })
  graph.createNode('RECTANGLE', frame.id, {
    x: 25,
    y: 25,
    width: 10,
    height: 10,
    fills: solidFill(1, 1, 1),
    blendMode: childBlend
  })
  return { graph, pageId: page.id, frameId: frame.id }
}

// Figma exports a layer by itself, without the page around and behind it, even when it blends.
test('selection export leaves out page neighbours when only a descendant blends', () => {
  const { graph, pageId, frameId } = frameOverNeighbour('PASS_THROUGH', 'MULTIPLY')
  const pixelAt = exportedRgba(graph, pageId, frameId)

  expect(pixelAt(5, 5)[3]).toBe(0)
  expect(pixelAt(30, 30)).toEqual([255, 255, 255, 255])
})

test('selection export leaves out page neighbours when the node itself blends', () => {
  const { graph, pageId, frameId } = frameOverNeighbour('MULTIPLY', 'NORMAL')
  const pixelAt = exportedRgba(graph, pageId, frameId)

  expect(pixelAt(5, 5)[3]).toBe(0)
  expect(pixelAt(30, 30)).toEqual([255, 255, 255, 255])
})

test('selection export leaves out page neighbours when the node blurs its background', () => {
  const backgroundBlur: Effect = {
    type: 'BACKGROUND_BLUR',
    radius: 16,
    spread: 0,
    offset: { x: 0, y: 0 },
    color: { r: 0, g: 0, b: 0, a: 1 },
    visible: true,
    blendMode: 'NORMAL',
    showShadowBehindNode: false
  }
  const { graph, pageId, frameId } = frameOverNeighbour('PASS_THROUGH', 'NORMAL', [backgroundBlur])
  const pixelAt = exportedRgba(graph, pageId, frameId)

  expect(pixelAt(5, 5)[3]).toBe(0)
  expect(pixelAt(30, 30)).toEqual([255, 255, 255, 255])
})

test('a maximum dimension fits the complete selection while normal exports keep their scale', async () => {
  const graph = new SceneGraph()
  const { id: pageId } = graph.getPages()[0]
  const ids = [0, 620].map(
    (offset) =>
      graph.createNode('RECTANGLE', pageId, {
        x: offset,
        y: offset / 2,
        width: 80,
        height: 30,
        fills: solidFill(1, 0, 0)
      }).id
  )
  const codec = createCanvasKitRasterCodec(ck)
  for (const [maxDimension, width, height] of [
    [240, 240, 117],
    [undefined, 1_400, 680]
  ] as const) {
    const png = expectDefined(
      await headlessRenderNodes(graph, pageId, ids, { scale: 2, maxDimension }),
      'selection PNG'
    )
    expect(codec.decode(png)).toMatchObject({ width, height })
  }
})

/** A blue square under a white one that overlaps its right half, both on the page. */
function overlappingPair(topBlend: 'NORMAL' | 'MULTIPLY', topColor = solidFill(1, 1, 1)) {
  const graph = new SceneGraph()
  const page = graph.getPages()[0]
  const bottom = graph.createNode('RECTANGLE', page.id, {
    width: 40,
    height: 40,
    fills: solidFill(0, 0, 1)
  })
  const top = graph.createNode('RECTANGLE', page.id, {
    x: 20,
    width: 40,
    height: 40,
    fills: topColor,
    blendMode: topBlend
  })
  return { graph, pageId: page.id, ids: [top.id, bottom.id] }
}

test('a multi-layer export stacks the layers as the page does, whatever order they are given in', () => {
  const { graph, pageId, ids } = overlappingPair('NORMAL', solidFill(1, 0, 0))
  expect(exportedRgba(graph, pageId, ids)(30, 20)).toEqual([255, 0, 0, 255])
})

test('a layer blends with the selected layers under it', () => {
  const multiply = overlappingPair('MULTIPLY')
  expect(exportedRgba(multiply.graph, multiply.pageId, multiply.ids)(30, 20)).toEqual([
    0, 0, 255, 255
  ])
  const normal = overlappingPair('NORMAL')
  expect(exportedRgba(normal.graph, normal.pageId, normal.ids)(30, 20)).toEqual([
    255, 255, 255, 255
  ])
})

test('a background blur blurs the selected layers behind it', () => {
  const graph = new SceneGraph()
  const page = graph.getPages()[0]
  const left = graph.createNode('RECTANGLE', page.id, {
    width: 20,
    height: 40,
    fills: solidFill(0, 0, 0)
  })
  const right = graph.createNode('RECTANGLE', page.id, {
    x: 20,
    width: 20,
    height: 40,
    fills: solidFill(1, 1, 1)
  })
  const glass = graph.createNode('FRAME', page.id, {
    width: 40,
    height: 40,
    fills: [{ ...solidFill(1, 1, 1)[0], opacity: 0.01 }],
    effects: [
      {
        type: 'BACKGROUND_BLUR',
        radius: 16,
        spread: 0,
        offset: { x: 0, y: 0 },
        color: { r: 0, g: 0, b: 0, a: 1 },
        visible: true,
        blendMode: 'NORMAL',
        showShadowBehindNode: false
      }
    ]
  })
  const [red] = exportedRgba(graph, page.id, [left.id, right.id, glass.id])(18, 20)
  // Sharp, the black half reads 0 beside the edge; blurred, the white half bleeds into it.
  expect(red).toBeGreaterThan(40)
})

test('selection export draws a selected layer once when its frame is selected too', () => {
  const graph = new SceneGraph()
  const page = graph.getPages()[0]
  const frame = graph.createNode('FRAME', page.id, {
    x: 20,
    y: 20,
    width: 40,
    height: 40,
    fills: []
  })
  const child = graph.createNode('RECTANGLE', frame.id, {
    x: 0,
    y: 0,
    width: 20,
    height: 20,
    fills: solidFill(1, 1, 1),
    opacity: 0.5
  })
  const pixelAt = exportedRgba(graph, page.id, [frame.id, child.id])

  expect(pixelAt(10, 10)[3]).toBe(128)
  expect(pixelAt(30, 30)[3]).toBe(0)
})

// A layer exports as much as the frames around it show, as its render bounds take it, with
// another layer selected beside it too.
test('a clipped layer exported beside another stays clipped by its frame', () => {
  const graph = new SceneGraph()
  const page = graph.getPages()[0]
  const frame = graph.createNode('FRAME', page.id, {
    x: 0,
    y: 0,
    width: 40,
    height: 40,
    fills: [],
    clipsContent: true,
    cornerRadius: 0
  })
  const clipped = graph.createNode('RECTANGLE', frame.id, {
    x: 20,
    y: 20,
    width: 40,
    height: 40,
    fills: solidFill(1, 0, 0)
  })
  // Out past the frame, so the export reaches over where the clipped layer would overflow.
  const beside = graph.createNode('RECTANGLE', page.id, {
    x: 70,
    y: 70,
    width: 10,
    height: 10,
    fills: solidFill(0, 0, 1)
  })
  const pixel = exportedRgba(graph, page.id, [clipped.id, beside.id])
  // The export spans 20…80: the clipped layer shows up to the frame's edge at 40.
  expect(pixel(10, 10)).toEqual([255, 0, 0, 255])
  expect(pixel(30, 30)).toEqual([0, 0, 0, 0])
  expect(pixel(55, 55)).toEqual([0, 0, 255, 255])
})

test('a turned layer exported out of a skewed frame keeps the shape the canvas draws', () => {
  const graph = new SceneGraph()
  const page = graph.getPages()[0]
  const frame = graph.createNode('FRAME', page.id, {
    width: 300,
    height: 300,
    skew: 30,
    clipsContent: false,
    fills: []
  })
  const child = graph.createNode('RECTANGLE', frame.id, {
    x: 100,
    y: 100,
    width: 100,
    height: 80,
    rotation: 45,
    fills: solidFill(1, 0, 0)
  })
  const { nw, ne, se, sw } = getWorldHandles(child, graph)
  const corners = [nw, ne, se, sw]
  const left = Math.min(nw.x, ne.x, se.x, sw.x)
  const top = Math.min(nw.y, ne.y, se.y, sw.y)
  const middle = { x: (nw.x + se.x) / 2, y: (nw.y + se.y) / 2 }
  const pixelAt = exportedRgba(graph, page.id, child.id)
  // Just inside each corner is painted and just outside is not.
  const toward = (corner: Vector, share: number) =>
    pixelAt(
      Math.floor(middle.x + (corner.x - middle.x) * share - left),
      Math.floor(middle.y + (corner.y - middle.y) * share - top)
    )
  for (const corner of corners) expect(toward(corner, 0.9)).toEqual([255, 0, 0, 255])
  const svg = expectDefined(renderNodesToSVG(graph, page.id, [child.id]), 'svg')
  const [, matrix] = expectDefined(/matrix\(([^)]+)\)/.exec(svg), 'matrix')
  const [a, b, c, d] = matrix.split(' ').map(Number)
  expect(Math.hypot(a, b) * 100).toBeCloseTo(Math.hypot(ne.x - nw.x, ne.y - nw.y), 2)
  expect(Math.hypot(c, d) * 80).toBeCloseTo(Math.hypot(sw.x - nw.x, sw.y - nw.y), 2)
})
