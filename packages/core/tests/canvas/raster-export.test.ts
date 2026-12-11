import { beforeAll, describe, expect, mock, test } from 'bun:test'

import type { Canvas } from '@open-pencil/canvaskit'
import { SkiaRenderer } from '@open-pencil/core/canvas'
import { getCanvasKit } from '@open-pencil/core/canvaskit'
import { renderNodesToImage } from '@open-pencil/core/io/formats/raster'
import { SceneGraph, type ColorProfile } from '@open-pencil/scene-graph'
import { getWorldMatrix } from '@open-pencil/scene-graph/coordinate'
import { pixelLength } from '@open-pencil/scene-graph/text'
import { expectDefined } from '@open-pencil/test-support/assert'
import { asDouble } from '@open-pencil/test-support/doubles'

import { NodePathCaches } from '#core/canvas/paths/cache'
import { renderSceneToCanvas } from '#core/canvas/renderer/pipeline'
import { prepareSelectionRenderGraph } from '#core/io/formats/raster/render'
import { extractExportGraph } from '#core/io/subgraph'
let ck: Awaited<ReturnType<typeof getCanvasKit>>

function rectangleCommandsBlob(x: number, y: number, width: number, height: number): Uint8Array {
  const blob = new Uint8Array(1 + 4 * 9 + 1)
  const view = new DataView(blob.buffer)
  const points = [
    { command: 1, x, y },
    { command: 2, x: x + width, y },
    { command: 2, x: x + width, y: y + height },
    { command: 2, x, y: y + height }
  ]
  let offset = 0
  for (const point of points) {
    blob[offset] = point.command
    view.setFloat32(offset + 1, point.x, true)
    view.setFloat32(offset + 5, point.y, true)
    offset += 9
  }
  blob[offset] = 0
  return blob
}

beforeAll(async () => {
  ck = await getCanvasKit()
})

describe('raster export', () => {
  test('full-resolution rendering disables previews and restores viewport/mode even on failure', () => {
    const graph = new SceneGraph()
    const page = graph.getPages()[0]
    graph.createNode('RECTANGLE', page.id)
    const viewport = { x: 1, y: 2, w: 3, h: 4 }
    const renderer = {
      documentColorSpace: 'srgb' as ColorProfile,
      useDocumentColorSpace(space: ColorProfile) {
        this.documentColorSpace = space
      },
      editingTextId: null,
      invalidateNodePicture: mock(() => undefined),
      viewportImageRendering: true,
      worldViewport: viewport,
      nodePaths: new NodePathCaches(),
      renderNode() {
        expect(this.viewportImageRendering).toBe(false)
        throw new Error('drawing failed')
      }
    }
    expect(() => renderSceneToCanvas(renderer, asDouble<Canvas>({}), graph, page.id)).toThrow(
      'drawing failed'
    )
    expect(renderer.viewportImageRendering).toBe(true)
    expect(renderer.worldViewport).toBe(viewport)
  })

  test('draws the text being edited from its saved glyphs and drops its live picture', () => {
    const graph = new SceneGraph()
    const page = graph.getPages()[0]
    graph.createNode('RECTANGLE', page.id)
    const invalidated: string[] = []
    const seen: Array<string | null> = []
    const renderer = {
      documentColorSpace: 'srgb' as ColorProfile,
      useDocumentColorSpace(space: ColorProfile) {
        this.documentColorSpace = space
      },
      editingTextId: 'edited' as string | null,
      invalidateNodePicture: mock((id: string) => {
        invalidated.push(id)
      }),
      viewportImageRendering: false,
      worldViewport: { x: 0, y: 0, w: 1, h: 1 },
      nodePaths: new NodePathCaches(),
      renderNode() {
        seen.push(this.editingTextId)
      }
    }
    renderSceneToCanvas(renderer, asDouble<Canvas>({}), graph, page.id)
    expect(seen).toEqual([null])
    expect(renderer.editingTextId).toBe('edited')
    expect(invalidated).toEqual(['edited', 'edited'])
  })

  test('preserves transformed top-level nodes when preparing a page export', () => {
    const graph = new SceneGraph()
    const page = graph.getPages()[0]
    const connector = graph.createNode('FRAME', page.id, {
      x: 120,
      y: 80,
      width: 40,
      height: 20,
      rotation: 90,
      flipX: true,
      fills: []
    })
    const before = getWorldMatrix(connector, graph)

    const extracted = extractExportGraph(graph, { scope: 'selection', nodeIds: page.childIds })
    const exportPageId = expectDefined(extracted.pageId, 'export page')
    prepareSelectionRenderGraph(graph, extracted.graph, exportPageId, page.childIds)

    const exportedConnector = expectDefined(extracted.graph.getNode(connector.id), 'connector')
    expect(getWorldMatrix(exportedConnector, extracted.graph)).toEqual(before)
  })

  test('preserves the world transform when flattening a nested export selection', () => {
    const graph = new SceneGraph()
    const page = graph.getPages()[0]
    const parent = graph.createNode('FRAME', page.id, {
      x: 200,
      y: 100,
      width: 100,
      height: 80,
      rotation: -90,
      flipX: true,
      fills: []
    })
    const connector = graph.createNode('FRAME', parent.id, {
      x: 15,
      y: 25,
      width: 40,
      height: 20,
      rotation: 90,
      flipX: true,
      fills: []
    })
    const before = getWorldMatrix(connector, graph)
    const extracted = extractExportGraph(graph, {
      scope: 'selection',
      nodeIds: [connector.id]
    })
    const exportPageId = expectDefined(extracted.pageId, 'export page')
    prepareSelectionRenderGraph(graph, extracted.graph, exportPageId, [connector.id])

    const exportedConnector = expectDefined(extracted.graph.getNode(connector.id), 'connector')
    const after = getWorldMatrix(exportedConnector, extracted.graph)
    for (let index = 0; index < before.length; index++) {
      expect(after[index]).toBeCloseTo(before[index], 8)
    }
  })

  test('selection export excludes ancestor backgrounds', async () => {
    const graph = new SceneGraph()
    const page = graph.getPages()[0]
    const section = graph.createNode('SECTION', page.id, {
      x: 20,
      y: 30,
      width: 100,
      height: 100,
      fills: [
        {
          type: 'SOLID',
          color: { r: 0.4, g: 0.4, b: 0.4, a: 1 },
          opacity: 1,
          visible: true
        }
      ]
    })
    const component = graph.createNode('COMPONENT', section.id, {
      x: 10,
      y: 10,
      width: 10,
      height: 10,
      fills: []
    })
    graph.createNode('RECTANGLE', component.id, {
      x: 3,
      y: 3,
      width: 4,
      height: 4,
      fills: [
        {
          type: 'SOLID',
          color: { r: 1, g: 0, b: 0, a: 1 },
          opacity: 1,
          visible: true
        }
      ]
    })

    const surface = expectDefined(ck.MakeSurface(1, 1), 'surface')
    const renderer = new SkiaRenderer(ck, surface)

    try {
      const png = expectDefined(
        renderNodesToImage(ck, renderer, graph, page.id, [component.id], {
          scale: 1,
          format: 'PNG'
        }),
        'png'
      )
      const image = expectDefined(ck.MakeImageFromEncoded(png), 'image')
      const pixels = expectDefined(
        image.readPixels(0, 0, {
          alphaType: ck.AlphaType.Unpremul,
          colorType: ck.ColorType.RGBA_8888,
          colorSpace: ck.ColorSpace.SRGB,
          width: image.width(),
          height: image.height()
        }),
        'pixels'
      )

      expect(pixels[3]).toBe(0)
      const centerAlpha = pixels[(5 * image.width() + 5) * 4 + 3]
      expect(centerAlpha).toBeGreaterThan(0)

      image.delete()
    } finally {
      surface.delete()
    }
  })

  test('keeps one-pixel transparent fringes when trimming exports', async () => {
    const graph = new SceneGraph()
    const page = graph.getPages()[0]
    const vector = graph.createNode('VECTOR', page.id, {
      width: 10,
      height: 10,
      fillGeometry: [{ windingRule: 'NONZERO', commandsBlob: rectangleCommandsBlob(1, 1, 8, 8) }],
      fills: [
        {
          type: 'SOLID',
          color: { r: 0, g: 0, b: 0, a: 1 },
          opacity: 1,
          visible: true
        }
      ]
    })

    const surface = expectDefined(ck.MakeSurface(1, 1), 'surface')
    const renderer = new SkiaRenderer(ck, surface)

    try {
      const png = expectDefined(
        renderNodesToImage(ck, renderer, graph, page.id, [vector.id], {
          scale: 1,
          format: 'PNG',
          trimTransparent: true
        }),
        'png'
      )
      const image = expectDefined(ck.MakeImageFromEncoded(png), 'image')

      expect(image.width()).toBe(10)
      expect(image.height()).toBe(10)

      image.delete()
    } finally {
      surface.delete()
    }
  })

  test('page exports can trim transparent text padding', async () => {
    const graph = new SceneGraph()
    const page = graph.getPages()[0]
    const text = graph.createNode('TEXT', page.id, {
      x: 0,
      y: 0,
      width: 120,
      height: 40,
      text: 'Primitives',
      fontSize: 30,
      lineHeight: pixelLength(40),
      fills: [
        {
          type: 'SOLID',
          color: { r: 0, g: 0, b: 0, a: 1 },
          opacity: 1,
          visible: true
        }
      ]
    })

    const surface = expectDefined(ck.MakeSurface(1, 1), 'surface')
    const renderer = new SkiaRenderer(ck, surface)
    await renderer.loadFonts()

    try {
      const untrimmed = expectDefined(
        renderNodesToImage(ck, renderer, graph, page.id, [text.id], {
          scale: 1,
          format: 'PNG'
        }),
        'untrimmed png'
      )
      const trimmed = expectDefined(
        renderNodesToImage(ck, renderer, graph, page.id, [text.id], {
          scale: 1,
          format: 'PNG',
          trimTransparent: true
        }),
        'trimmed png'
      )

      const untrimmedImage = expectDefined(ck.MakeImageFromEncoded(untrimmed), 'untrimmed image')
      const trimmedImage = expectDefined(ck.MakeImageFromEncoded(trimmed), 'trimmed image')

      expect(untrimmedImage.height()).toBe(40)
      expect(trimmedImage.height()).toBeLessThan(untrimmedImage.height())
      expect(trimmedImage.width()).toBeLessThan(untrimmedImage.width())

      untrimmedImage.delete()
      trimmedImage.delete()
    } finally {
      surface.delete()
    }
  })
})

describe('editor overlays in exports', () => {
  /** A frame whose layout grid would draw three columns, so any grid rect is unmistakable. */
  function frameWithLayoutGrid(graph: SceneGraph, pageId: string) {
    const frame = graph.createNode('FRAME', pageId, {
      x: 0,
      y: 0,
      width: 200,
      height: 100,
      fills: []
    })
    frame.source.fig.rawNodeFields = {
      layoutGrids: [
        {
          pattern: 'COLUMNS',
          visible: true,
          color: { r: 1, g: 0, b: 0, a: 0.1 },
          sectionSize: 40,
          gutterSize: 10,
          alignment: 'MIN',
          count: 3,
          offset: 10
        }
      ]
    }
    return frame
  }

  function countingCanvas(canvas: Canvas): { canvas: Canvas; rects: () => number } {
    let rects = 0
    const drawRect = canvas.drawRect.bind(canvas)
    ;(canvas as { drawRect: Canvas['drawRect'] }).drawRect = ((...args) => {
      rects++
      return drawRect(...args)
    }) as Canvas['drawRect']
    return { canvas, rects: () => rects }
  }

  test('an exported frame draws no layout grid, since the grid is an editor overlay', () => {
    const graph = new SceneGraph()
    const page = graph.getPages()[0]
    frameWithLayoutGrid(graph, page.id)

    const surface = expectDefined(ck.MakeSurface(200, 100), 'surface')
    const renderer = new SkiaRenderer(ck, surface)
    const counted = countingCanvas(surface.getCanvas())
    renderSceneToCanvas(renderer, counted.canvas, graph, page.id)

    expect(counted.rects()).toBe(0)
  })

  test('the canvas still draws the layout grid of the frame being designed', () => {
    const graph = new SceneGraph()
    const page = graph.getPages()[0]
    const frame = frameWithLayoutGrid(graph, page.id)

    const surface = expectDefined(ck.MakeSurface(200, 100), 'surface')
    const renderer = new SkiaRenderer(ck, surface)
    const counted = countingCanvas(surface.getCanvas())
    renderer.renderNode(counted.canvas, graph, frame.id, {})

    expect(counted.rects()).toBe(3)
  })

  test('an export that asks for no guides draws none of the canvas guides either', () => {
    const graph = new SceneGraph()
    const page = graph.getPages()[0]
    graph.createNode('FRAME', page.id, { width: 100, height: 100, fills: [] })

    const surface = expectDefined(ck.MakeSurface(100, 100), 'surface')
    const renderer = new SkiaRenderer(ck, surface)
    const counted = countingCanvas(surface.getCanvas())
    renderSceneToCanvas(renderer, counted.canvas, graph, page.id)

    expect(counted.rects()).toBe(0)
  })

  test('an export restores the renderer’s guides setting for the canvas afterwards', () => {
    const graph = new SceneGraph()
    const page = graph.getPages()[0]
    graph.createNode('FRAME', page.id, { width: 100, height: 100, fills: [] })

    const surface = expectDefined(ck.MakeSurface(100, 100), 'surface')
    const renderer = new SkiaRenderer(ck, surface)
    renderer.showGuides = true
    renderSceneToCanvas(renderer, surface.getCanvas(), graph, page.id)

    expect(renderer.showGuides).toBe(true)
  })

  test('a recorded scene chunk draws no layout grid once guides are off on the renderer', () => {
    const graph = new SceneGraph()
    const page = graph.getPages()[0]
    const frame = frameWithLayoutGrid(graph, page.id)

    const surface = expectDefined(ck.MakeSurface(200, 100), 'surface')
    const renderer = new SkiaRenderer(ck, surface)
    // Recorded chunks render with no overlays, so the renderer field carries the setting.
    renderer.showGuides = false
    const counted = countingCanvas(surface.getCanvas())
    renderer.renderNodeSelf(counted.canvas, graph, frame.id)

    expect(counted.rects()).toBe(0)
  })
})
