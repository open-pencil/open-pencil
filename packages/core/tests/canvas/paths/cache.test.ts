import { describe, expect, test } from 'bun:test'

import type { Path } from '@open-pencil/canvaskit'
import { SceneGraph, type SceneNode, type Stroke } from '@open-pencil/scene-graph'
import type { Color } from '@open-pencil/scene-graph/primitives'
import { expectDefined } from '@open-pencil/test-support/assert'

import { SkiaRenderer } from '#core/canvas'
import { createPathCache, NodePathCaches } from '#core/canvas/paths/cache'
import { render, renderSceneToCanvas } from '#core/canvas/renderer/pipeline'
import { getCanvasKit } from '#core/canvaskit'
import { createGraphEventSubscription } from '#core/editor/graph-events'
import { createDefaultEditorState } from '#core/editor/state'
import { drawRegionToImage, renderNodesToImage } from '#core/io/formats/raster/render'
import { renderThumbnail } from '#core/io/formats/raster/thumbnail'
import { drawPresentation } from '#core/present/draw'

const ck = await getCanvasKit()

function linePath(points: number): Path {
  const builder = new ck.PathBuilder()
  builder.moveTo(0, 0)
  for (let i = 1; i < points; i++) builder.lineTo(i, i % 2)
  return builder.detachAndDelete()
}

const STROKE: Stroke = {
  type: 'SOLID',
  color: { r: 0, g: 0, b: 0, a: 1 },
  weight: 1,
  opacity: 1,
  visible: true,
  align: 'CENTER'
}

function triangles(count: number, strokes: Stroke[] = []) {
  const graph = new SceneGraph()
  const page = expectDefined(graph.getPages()[0], 'default page')
  const ids: string[] = []
  for (let i = 0; i < count; i++) {
    const node = graph.createNode('VECTOR', page.id, {
      x: (i % 20) * 10,
      y: Math.floor(i / 20) * 10,
      width: 8,
      height: 8,
      fills: [
        { type: 'SOLID', color: { r: 0.2, g: 0.4, b: 0.8, a: 1 }, opacity: 1, visible: true }
      ],
      strokes,
      vectorNetwork: {
        vertices: [
          { x: 0, y: 0 },
          { x: 8, y: 0 },
          { x: 8, y: 8 }
        ],
        segments: [0, 1, 2].map((start) => ({
          start,
          end: (start + 1) % 3,
          tangentStart: { x: 0, y: 0 },
          tangentEnd: { x: 0, y: 0 }
        })),
        regions: [{ windingRule: 'NONZERO', loops: [[0, 1, 2]] }]
      }
    })
    ids.push(node.id)
  }
  return { graph, pageId: page.id, ids }
}

function replacementGraph(side: 'upper-right' | 'lower-left', graph = new SceneGraph()) {
  const page = expectDefined(graph.getPages()[0], 'default page')
  const vertices =
    side === 'upper-right'
      ? [
          { x: 0, y: 0 },
          { x: 40, y: 0 },
          { x: 40, y: 40 }
        ]
      : [
          { x: 0, y: 0 },
          { x: 0, y: 40 },
          { x: 40, y: 40 }
        ]
  const vectorNetwork: NonNullable<SceneNode['vectorNetwork']> = {
    vertices,
    segments: [0, 1, 2].map((start) => ({
      start,
      end: (start + 1) % 3,
      tangentStart: { x: 0, y: 0 },
      tangentEnd: { x: 0, y: 0 }
    })),
    regions: [{ windingRule: 'NONZERO', loops: [[0, 1, 2]] }]
  }
  graph.createNodeWithId('reused-vector', 'VECTOR', page.id, {
    x: 10,
    y: 10,
    width: 40,
    height: 40,
    fills: [{ type: 'SOLID', color: { r: 1, g: 0, b: 0, a: 1 }, opacity: 1, visible: true }],
    vectorNetwork
  })
  return { graph, pageId: page.id }
}

function effectGraph(fill: Color) {
  const graph = new SceneGraph()
  const page = expectDefined(graph.getPages()[0], 'default page')
  graph.createNodeWithId('reused-effect-shape', 'RECTANGLE', page.id, {
    x: 10,
    y: 10,
    width: 40,
    height: 40,
    fills: [{ type: 'SOLID', color: fill, opacity: 1, visible: true }],
    effects: [
      {
        type: 'DROP_SHADOW',
        radius: 8,
        spread: 0,
        offset: { x: 0, y: 0 },
        color: { r: 0, g: 0, b: 0, a: 1 },
        visible: true,
        blendMode: 'NORMAL',
        showShadowBehindNode: false
      }
    ]
  })
  return { graph, pageId: page.id }
}

function surfacePixels(renderer: SkiaRenderer): Uint8Array {
  renderer.surface.flush()
  const image = renderer.surface.makeImageSnapshot()
  try {
    return Uint8Array.from(
      expectDefined(
        image.readPixels(0, 0, {
          width: 256,
          height: 256,
          colorType: ck.ColorType.RGBA_8888,
          alphaType: ck.AlphaType.Unpremul,
          colorSpace: ck.ColorSpace.SRGB
        }),
        'canvas pixels'
      )
    )
  } finally {
    image.delete()
  }
}

function pixelAt(pixels: Uint8Array, x: number, y: number, width = 256): number[] {
  const offset = (y * width + x) * 4
  return Array.from(pixels.subarray(offset, offset + 4))
}

function imagePixels(png: Uint8Array) {
  const image = expectDefined(ck.MakeImageFromEncoded(png), 'decoded PNG')
  try {
    const pixels = expectDefined(
      image.readPixels(0, 0, {
        width: image.width(),
        height: image.height(),
        colorType: ck.ColorType.RGBA_8888,
        alphaType: ck.AlphaType.Unpremul,
        colorSpace: ck.ColorSpace.SRGB
      }),
      'export pixels'
    )
    return { width: image.width(), pixels: Uint8Array.from(pixels) }
  } finally {
    image.delete()
  }
}

function exportPixels(renderer: SkiaRenderer, graph: SceneGraph, pageId: string) {
  const png = expectDefined(
    renderNodesToImage(ck, renderer, graph, pageId, ['reused-vector'], {
      scale: 1,
      format: 'PNG'
    }),
    'vector PNG'
  )
  return imagePixels(png)
}

function withRenderer(pageId: string, run: (renderer: SkiaRenderer) => void) {
  const renderer = new SkiaRenderer(ck, expectDefined(ck.MakeSurface(256, 256), 'surface'))
  renderer.viewportWidth = 256
  renderer.viewportHeight = 256
  renderer.pageId = pageId
  renderer.pageColor = { r: 1, g: 1, b: 1, a: 1 }
  try {
    run(renderer)
  } finally {
    renderer.destroy()
  }
}

describe('path cache', () => {
  test('evicts the least recently used paths by point count and deletes them', () => {
    const cache = createPathCache({ maxPoints: 40 })
    const [a, b, c] = [linePath(10), linePath(10), linePath(10)]
    cache.set('a', [a])
    cache.set('b', [b])
    cache.get('a')
    cache.set('c', [c])
    expect(cache.weight).toBeLessThanOrEqual(40)
    expect([...cache].map(([key]) => key)).toEqual(['a', 'c'])
    expect(b.isDeleted()).toBe(true)
    expect(a.isDeleted()).toBe(false)
    cache.clear()
    expect(a.isDeleted() && c.isDeleted()).toBe(true)
  })

  test('keeps paths larger than a cache until they are released', () => {
    const paths = new NodePathCaches({ maxPoints: 20 })
    const huge = linePath(50)
    paths.store(paths.vector, 'huge', [huge])
    expect(paths.vector.has('huge')).toBe(false)
    expect(huge.isDeleted()).toBe(false)
    paths.releaseUncached()
    expect(huge.isDeleted()).toBe(true)
  })
})

describe('renderer path caches', () => {
  test('redraws replacement graph vectors whose node ids were reused', () => {
    const before = replacementGraph('upper-right')
    const after = replacementGraph('lower-left')
    withRenderer(before.pageId, (renderer) => {
      const state = createDefaultEditorState(before.pageId)
      state.pageColor = { r: 1, g: 1, b: 1, a: 1 }
      renderer.renderFromEditorState(state, before.graph, null, 256, 256, false, 'scene')
      const beforePixels = surfacePixels(renderer)

      state.currentPageId = after.pageId
      renderer.renderFromEditorState(state, after.graph, null, 256, 256, false, 'scene')
      const afterPixels = surfacePixels(renderer)

      expect(pixelAt(beforePixels, 45, 15)).toEqual([255, 0, 0, 255])
      expect(pixelAt(beforePixels, 15, 45)).toEqual([255, 255, 255, 255])
      expect(pixelAt(afterPixels, 45, 15)).toEqual([255, 255, 255, 255])
      expect(pixelAt(afterPixels, 15, 45)).toEqual([255, 0, 0, 255])
    })
  })

  test('draws replacement graph vectors through the direct canvas method', () => {
    const before = replacementGraph('upper-right')
    const after = replacementGraph('lower-left')
    withRenderer(before.pageId, (renderer) => {
      const state = createDefaultEditorState(before.pageId)
      state.pageColor = { r: 1, g: 1, b: 1, a: 1 }
      renderer.renderFromEditorState(state, before.graph, null, 256, 256, false, 'scene')
      const canvas = renderer.surface.getCanvas()
      canvas.clear(ck.Color4f(1, 1, 1, 1))

      renderer.renderSceneToCanvas(canvas, after.graph, after.pageId)
      const pixels = surfacePixels(renderer)

      expect(pixelAt(pixels, 45, 15)).toEqual([255, 255, 255, 255])
      expect(pixelAt(pixels, 15, 45)).toEqual([255, 0, 0, 255])
    })
  })

  test('does not reuse effect pictures from another graph during direct canvas draws', () => {
    const document = effectGraph({ r: 1, g: 0, b: 0, a: 1 })
    const exportGraph = effectGraph({ r: 0, g: 0, b: 1, a: 1 })
    withRenderer(document.pageId, (renderer) => {
      const state = createDefaultEditorState(document.pageId)
      state.pageColor = { r: 1, g: 1, b: 1, a: 1 }
      renderer.renderFromEditorState(state, document.graph, null, 256, 256, false, 'scene')
      const viewportPicture = expectDefined(
        renderer.nodePictures.get('reused-effect-shape'),
        'viewport effect picture'
      )

      const canvas = renderer.surface.getCanvas()
      canvas.clear(ck.Color4f(1, 1, 1, 1))
      renderer.renderSceneToCanvas(canvas, exportGraph.graph, exportGraph.pageId)
      const pixels = surfacePixels(renderer)

      expect(pixelAt(pixels, 30, 30)).toEqual([0, 0, 255, 255])
      expect(renderer.nodePictures.get('reused-effect-shape')).toBe(viewportPicture)
    })
  })

  test('draws each graph with its own effects before the first viewport render', () => {
    const first = effectGraph({ r: 1, g: 0, b: 0, a: 1 })
    const second = effectGraph({ r: 0, g: 0, b: 1, a: 1 })
    withRenderer(first.pageId, (renderer) => {
      const canvas = renderer.surface.getCanvas()
      renderer.renderSceneToCanvas(canvas, first.graph, first.pageId)
      expect(pixelAt(surfacePixels(renderer), 30, 30)).toEqual([255, 0, 0, 255])

      canvas.clear(ck.WHITE)
      renderer.renderSceneToCanvas(canvas, second.graph, second.pageId)
      expect(pixelAt(surfacePixels(renderer), 30, 30)).toEqual([0, 0, 255, 255])
    })
  })

  test('exports replacement graph vectors whose node ids were reused', () => {
    const before = replacementGraph('upper-right')
    const after = replacementGraph('lower-left')
    withRenderer(before.pageId, (renderer) => {
      const beforeImage = exportPixels(renderer, before.graph, before.pageId)
      const afterImage = exportPixels(renderer, after.graph, after.pageId)

      expect(afterImage.width).toBe(40)
      expect(pixelAt(beforeImage.pixels, 35, 5, beforeImage.width)).toEqual([255, 0, 0, 255])
      expect(pixelAt(beforeImage.pixels, 5, 35, beforeImage.width)).toEqual([0, 0, 0, 0])
      expect(pixelAt(afterImage.pixels, 35, 5, afterImage.width)).toEqual([0, 0, 0, 0])
      expect(pixelAt(afterImage.pixels, 5, 35, afterImage.width)).toEqual([255, 0, 0, 255])
    })
  })

  test('renders thumbnails from replacement graphs with reused node ids', () => {
    const before = replacementGraph('upper-right')
    const after = replacementGraph('lower-left')
    withRenderer(before.pageId, (renderer) => {
      const beforeImage = imagePixels(
        expectDefined(
          renderThumbnail(ck, renderer, before.graph, before.pageId, 40, 40),
          'original thumbnail'
        )
      )
      const afterImage = imagePixels(
        expectDefined(
          renderThumbnail(ck, renderer, after.graph, after.pageId, 40, 40),
          'replacement thumbnail'
        )
      )

      expect(afterImage.width).toBe(40)
      expect(pixelAt(beforeImage.pixels, 35, 5, beforeImage.width)).toEqual([255, 0, 0, 255])
      expect(pixelAt(afterImage.pixels, 35, 5, afterImage.width)).not.toEqual([255, 0, 0, 255])
      expect(pixelAt(afterImage.pixels, 5, 35, afterImage.width)).toEqual([255, 0, 0, 255])
    })
  })

  test('draws regions from replacement graphs with reused node ids', () => {
    const before = replacementGraph('upper-right')
    const after = replacementGraph('lower-left')
    const bounds = { minX: 10, minY: 10, maxX: 50, maxY: 50 }
    withRenderer(before.pageId, (renderer) => {
      const beforeImage = imagePixels(
        expectDefined(
          drawRegionToImage(ck, renderer, before.graph, before.pageId, bounds, 1),
          'original region image'
        )
      )
      const afterImage = imagePixels(
        expectDefined(
          drawRegionToImage(ck, renderer, after.graph, after.pageId, bounds, 1),
          'replacement region image'
        )
      )

      expect(afterImage.width).toBe(40)
      expect(pixelAt(beforeImage.pixels, 35, 5, beforeImage.width)).toEqual([255, 0, 0, 255])
      expect(pixelAt(afterImage.pixels, 35, 5, afterImage.width)).not.toEqual([255, 0, 0, 255])
      expect(pixelAt(afterImage.pixels, 5, 35, afterImage.width)).toEqual([255, 0, 0, 255])
    })
  })

  test('keep the paths of the drawn graph while it is exported', () => {
    const { graph, pageId } = replacementGraph('upper-right')
    withRenderer(pageId, (renderer) => {
      renderer.renderFromEditorState(createDefaultEditorState(pageId), graph, null, 256, 256, false)
      const cached = renderer.nodePaths.vector.get('reused-vector')
      expect(cached).toBeDefined()

      exportPixels(renderer, graph, pageId)

      expect(renderer.nodePaths.vector.get('reused-vector')).toBe(cached)
    })
  })

  test('redraw the drawn graph after another graph reusing its ids is exported', () => {
    const document = replacementGraph('upper-right')
    const library = replacementGraph('lower-left')
    withRenderer(document.pageId, (renderer) => {
      const state = createDefaultEditorState(document.pageId)
      state.pageColor = { r: 1, g: 1, b: 1, a: 1 }
      renderer.renderFromEditorState(state, document.graph, null, 256, 256, false, 'scene')

      exportPixels(renderer, library.graph, library.pageId)
      renderer.renderFromEditorState(state, document.graph, null, 256, 256, false, 'scene')
      const pixels = surfacePixels(renderer)

      expect(pixelAt(pixels, 45, 15)).toEqual([255, 0, 0, 255])
      expect(pixelAt(pixels, 15, 45)).toEqual([255, 255, 255, 255])
    })
  })

  test('stay the open document’s while another reusing its ids is exported', () => {
    const document = replacementGraph('upper-right')
    const library = replacementGraph('lower-left')
    withRenderer(document.pageId, (renderer) => {
      const state = createDefaultEditorState(document.pageId)
      renderer.renderFromEditorState(state, document.graph, null, 256, 256, false)
      const cached = expectDefined(renderer.nodePaths.vector.get('reused-vector'), 'drawn path')

      exportPixels(renderer, library.graph, library.pageId)

      // Flatten and Outline stroke read these paths without a frame in between.
      const node = expectDefined(document.graph.getNode('reused-vector'), 'vector')
      expect(renderer.getVectorPaths(node)).toBe(cached)
      expect(cached.every((path) => !path.isDeleted())).toBe(true)
    })
  })

  test('draw a layer created with a deleted layer id from its own geometry', () => {
    const { graph, pageId } = replacementGraph('upper-right')
    withRenderer(pageId, (renderer) => {
      const graphEvents = createGraphEventSubscription({
        getGraph: () => graph,
        getRenderers: () => [renderer],
        scheduleComponentSync: () => undefined,
        requestRender: () => undefined,
        emitEditorEvent: () => undefined
      })
      graphEvents.subscribeToGraph()
      const state = createDefaultEditorState(pageId)
      state.pageColor = { r: 1, g: 1, b: 1, a: 1 }
      renderer.renderFromEditorState(state, graph, null, 256, 256, false, 'scene')

      graph.deleteNode('reused-vector')
      replacementGraph('lower-left', graph)
      renderer.renderFromEditorState(state, graph, null, 256, 256, false, 'scene')
      const pixels = surfacePixels(renderer)

      expect(pixelAt(pixels, 45, 15)).toEqual([255, 255, 255, 255])
      expect(pixelAt(pixels, 15, 45)).toEqual([255, 0, 0, 255])
      graphEvents.unsubscribeFromGraph()
    })
  })

  test('redraws vector paths when presenting a replacement graph', () => {
    const before = replacementGraph('upper-right')
    const after = replacementGraph('lower-left')
    for (const { graph, pageId } of [before, after]) {
      graph.createNodeWithId('slide', 'FRAME', pageId, {
        width: 60,
        height: 60,
        fills: [{ type: 'SOLID', color: { r: 1, g: 1, b: 1, a: 1 }, opacity: 1, visible: true }]
      })
      graph.reparentNode('reused-vector', 'slide')
    }
    const scene = {
      slides: [{ id: 'slide', frame: { x: 0, y: 0, opacity: 1, dim: 0 } }],
      layers: new Map()
    }
    withRenderer(before.pageId, (renderer) => {
      drawPresentation(renderer, before.graph, scene)
      const beforePixels = surfacePixels(renderer)
      drawPresentation(renderer, after.graph, scene)
      const afterPixels = surfacePixels(renderer)

      expect(pixelAt(beforePixels, 192, 64)).toEqual([255, 0, 0, 255])
      expect(pixelAt(beforePixels, 64, 192)).toEqual([255, 255, 255, 255])
      expect(pixelAt(afterPixels, 192, 64)).toEqual([255, 255, 255, 255])
      expect(pixelAt(afterPixels, 64, 192)).toEqual([255, 0, 0, 255])
    })
  })

  test('stay within their point budget however many vectors are drawn', () => {
    const { graph, pageId } = triangles(200)
    withRenderer(pageId, (renderer) => {
      renderer.nodePaths = new NodePathCaches({ maxPoints: 400 })
      const earliest = [linePath(4)]
      renderer.nodePaths.vector.set('earliest', earliest)
      render(renderer, graph, new Set(), {}, 1, 'scene', true)
      expect(renderer.nodePaths.vector.size).toBeGreaterThan(0)
      expect(renderer.nodePaths.vector.weight).toBeLessThanOrEqual(400)
      expect(earliest.every((path) => path.isDeleted())).toBe(true)
    })
  })

  test('invalidating a vector deletes every path built for it and keeps the others', () => {
    const { pageId, ids } = triangles(2, [STROKE])
    const [edited, other] = ids
    withRenderer(pageId, (renderer) => {
      const { vector, vectorStroke, strokeOutline, fillGeometry, strokeGeometry } =
        renderer.nodePaths
      const caches = [vector, vectorStroke, strokeOutline, fillGeometry, strokeGeometry]
      const built = caches.map((cache) => {
        const paths = [linePath(3)]
        const key = cache === strokeOutline ? `${edited}|runs|1|NONE` : edited
        renderer.nodePaths.store(cache, key, paths)
        cache.set(other, [linePath(3)])
        return paths
      })
      renderer.invalidateVectorPath(edited)
      for (const cache of caches) expect([...cache].map(([key]) => key)).toEqual([other])
      expect(built.flat().every((path) => path.isDeleted())).toBe(true)
    })
  })

  test('stroke outlines of filled vectors are built once and reused by later frames', () => {
    const { graph, pageId } = triangles(3, [STROKE])
    withRenderer(pageId, (renderer) => {
      render(renderer, graph, new Set(), {}, 1, 'scene', true)
      const outlines = [...renderer.nodePaths.strokeOutline.values()].flat()
      expect(outlines).toHaveLength(3)
      renderer.invalidateAllPictures()
      render(renderer, graph, new Set(), {}, 2, 'scene', true)
      expect([...renderer.nodePaths.strokeOutline.values()].flat()).toEqual(outlines)
      expect(outlines.some((path) => path.isDeleted())).toBe(false)
    })
  })

  test('an export releases the paths earlier drawing could not cache', () => {
    const { graph, pageId } = triangles(1)
    withRenderer(pageId, (renderer) => {
      renderer.nodePaths = new NodePathCaches({ maxPoints: 20 })
      const huge = linePath(50)
      renderer.nodePaths.store(renderer.nodePaths.fillGeometry, 'huge', [huge])
      renderSceneToCanvas(renderer, renderer.surface.getCanvas(), graph, pageId)
      expect(huge.isDeleted()).toBe(true)
    })
  })
})
