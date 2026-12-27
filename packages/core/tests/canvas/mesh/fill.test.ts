import { expect, test } from 'bun:test'

import { getCanvasKit } from '@open-pencil/core/canvaskit'
import { SceneGraph, type Stroke } from '@open-pencil/scene-graph'
import { createMeshPaint, uniformMesh, withMeshPaints } from '@open-pencil/scene-graph/mesh'
import { expectDefined } from '@open-pencil/test-support/assert'

import { SkiaRenderer } from '#core/canvas/renderer/skia'

const SIZE = 200

/** Draws a 200 × 200 rectangle with `fills` and reads its pixels, red, green, blue, alpha. */
async function draw(build: (graph: SceneGraph, pageId: string) => string) {
  const ck = await getCanvasKit()
  const surface = expectDefined(ck.MakeSurface(SIZE, SIZE), 'surface')
  const renderer = new SkiaRenderer(ck, surface)
  const graph = new SceneGraph()
  const page = expectDefined(graph.getPages()[0], 'page')
  const node = expectDefined(graph.getNode(build(graph, page.id)), 'node')
  try {
    const canvas = surface.getCanvas()
    canvas.clear(ck.TRANSPARENT)
    renderer.renderShape(canvas, node, graph)
    surface.flush()
    const image = surface.makeImageSnapshot()
    try {
      const pixels = expectDefined(
        image.readPixels(0, 0, {
          width: SIZE,
          height: SIZE,
          colorType: ck.ColorType.RGBA_8888,
          alphaType: ck.AlphaType.Unpremul,
          colorSpace: ck.ColorSpace.SRGB
        }),
        'pixels'
      )
      return {
        at: (x: number, y: number) =>
          Array.from(pixels.subarray((y * SIZE + x) * 4, (y * SIZE + x) * 4 + 4)),
        cached: renderer.meshes.drawn.size
      }
    } finally {
      image.delete()
    }
  } finally {
    renderer.destroy()
  }
}

const BLACK = { r: 0, g: 0, b: 0, a: 1 }
const WHITE = { r: 1, g: 1, b: 1, a: 1 }

test('a mesh paint draws its mesh, not the frame it keeps for Figma', async () => {
  const { at, cached } = await draw((graph, pageId) => {
    const { paint, mesh } = createMeshPaint(uniformMesh(2, 2, (column) => (column ? WHITE : BLACK)))
    const node = graph.createNode('RECTANGLE', pageId, { width: SIZE, height: SIZE })
    graph.updateNode(node.id, {
      fills: [paint],
      pluginData: withMeshPaints(node, [paint], [mesh])
    })
    return node.id
  })
  // pen.dev draws this mesh 15, 47, 128, 209 at these columns (#2492).
  for (const [x, red] of [
    [25, 15],
    [50, 47],
    [100, 128],
    [150, 209]
  ]) {
    const [r, g, b, a] = at(x, 100)
    expect(Math.abs(r - red)).toBeLessThanOrEqual(2)
    expect(g).toBe(r)
    expect(b).toBe(r)
    expect(a).toBe(255)
  }
  expect(cached).toBe(1)
})

test('an image paint whose mesh entry is gone draws nothing until its image is there', async () => {
  const { at } = await draw((graph, pageId) => {
    const { paint } = createMeshPaint(uniformMesh(2, 2, () => WHITE))
    return graph.createNode('RECTANGLE', pageId, { width: SIZE, height: SIZE, fills: [paint] }).id
  })
  expect(at(100, 100)[3]).toBe(0)
})

test('a stroke takes a mesh paint too', async () => {
  const { at } = await draw((graph, pageId) => {
    const { paint, mesh } = createMeshPaint(uniformMesh(2, 2, () => WHITE))
    const stroke: Stroke = { ...paint, weight: 20, align: 'INSIDE' }
    const node = graph.createNode('RECTANGLE', pageId, {
      width: SIZE,
      height: SIZE,
      strokes: [stroke],
      strokeWeight: 20
    })
    graph.updateNode(node.id, { pluginData: withMeshPaints(node, [paint], [mesh]) })
    return node.id
  })
  expect(at(5, 100)).toEqual([255, 255, 255, 255])
  expect(at(100, 100)[3]).toBe(0)
})
