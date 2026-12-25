import { afterEach, describe, expect, test } from 'bun:test'

import { pixelAt } from '#core-tests/canvas/renderer/tiles/helpers'
import { RED, WHITE } from '#core-tests/helpers/patterns'

import { createEditor, type Editor } from '@open-pencil/core'
import { SkiaRenderer } from '@open-pencil/core/canvas'
import { getCanvasKit } from '@open-pencil/core/canvaskit'
import { renderNodesToImage } from '@open-pencil/core/io/formats/raster'
import { SceneGraph } from '@open-pencil/scene-graph'
import { getWorldMatrix } from '@open-pencil/scene-graph/coordinate'
import Matrix from '@open-pencil/scene-graph/matrix'
import { expectDefined } from '@open-pencil/test-support/assert'
import { paint } from '@open-pencil/test-support/paints'

const ck = await getCanvasKit()
const SIZE = 120
/** One stretched column with no margins: the grid fills its frame with its colour. */
const FILLING_GRID = {
  pattern: 'COLUMNS' as const,
  type: 'STRETCH' as const,
  count: 1,
  offset: 0,
  color: RED
}

const cleanups: Array<() => void> = []
afterEach(() => {
  for (const cleanup of cleanups.splice(0)) cleanup()
})

function canvasFor(editor: Editor) {
  const renderer = new SkiaRenderer(ck, expectDefined(ck.MakeSurface(SIZE, SIZE)))
  cleanups.push(() => {
    editor.dispose()
    renderer.destroy()
  })
  const draw = (layer: 'overlays' | 'scene' = 'overlays') =>
    renderer.renderFromEditorState(editor.state, editor.graph, null, SIZE, SIZE, false, layer)
  const pixel = (x: number, y: number) => pixelAt(ck, renderer.surface, x, y)
  return { renderer, draw, pixel }
}

function griddedFrame(editor: Editor) {
  const frame = editor.graph.createNode('FRAME', editor.state.currentPageId, {
    x: 20,
    y: 20,
    width: 60,
    height: 40,
    fills: []
  })
  frame.source.fig.rawNodeFields = { layoutGrids: [FILLING_GRID] }
  return frame
}

describe('layout grid overlay', () => {
  test('follows a rotated frame nested in another', () => {
    const editor = createEditor()
    const { draw, pixel } = canvasFor(editor)
    const parent = editor.graph.createNode('FRAME', editor.state.currentPageId, {
      x: 10,
      y: 10,
      width: 100,
      height: 100,
      fills: []
    })
    const owner = editor.graph.createNode('FRAME', parent.id, {
      x: 30,
      y: 40,
      width: 60,
      height: 20,
      rotation: 90,
      fills: []
    })
    owner.source.fig.rawNodeFields = { layoutGrids: [FILLING_GRID] }
    const world = getWorldMatrix(owner, editor.graph)
    const at = (x: number, y: number) => {
      const point = Matrix.mapPoint(world, { x, y })
      return pixel(Math.round(point.x), Math.round(point.y))
    }
    draw()
    expect(at(50, 10)).toEqual([255, 0, 0, 255])
    expect(at(5, 5)).toEqual([255, 0, 0, 255])
    // Inside the box the frame would cover unrotated, outside the one it covers.
    expect(pixel(95, 60)[3]).toBe(0)
  })

  test('preview draws no grid, and editing shows it again on the next frame', () => {
    const editor = createEditor()
    const { draw, pixel } = canvasFor(editor)
    griddedFrame(editor)
    draw()
    expect(pixel(50, 40)).toEqual([255, 0, 0, 255])
    editor.startPlay()
    draw()
    expect(pixel(50, 40)[3]).toBe(0)
    editor.stopPlay()
    draw()
    expect(pixel(50, 40)).toEqual([255, 0, 0, 255])
  })

  test('a frame resized in a preview draws its grid at its new size', () => {
    const editor = createEditor()
    const { draw, pixel } = canvasFor(editor)
    const frame = griddedFrame(editor)
    draw()
    expect(pixel(90, 40)[3]).toBe(0)
    editor.graph.updateNodePreview(frame.id, { width: 80 })
    draw()
    expect(pixel(90, 40)).toEqual([255, 0, 0, 255])
  })

  test('a grid previewed in another colour draws in it', () => {
    const editor = createEditor()
    const { renderer, draw, pixel } = canvasFor(editor)
    editor.setCanvasKit(ck, renderer)
    const frame = griddedFrame(editor)
    draw()
    expect(pixel(50, 40)).toEqual([255, 0, 0, 255])
    const preview = editor.beginNodePreview()
    preview.update(frame.id, {
      layoutGrids: [{ ...FILLING_GRID, pattern: 'COLUMNS', color: { r: 0, g: 0, b: 1, a: 1 } }]
    })
    draw()
    expect(pixel(50, 40)).toEqual([0, 0, 255, 255])
    preview.cancel()
  })

  test('another document with the same layer ids draws its own grid', () => {
    // Two documents opened from one file share their layer ids.
    const sameIds = () => {
      let next = 0
      return () => `1:${next++}`
    }
    const first = createEditor({ graph: new SceneGraph(sameIds()) })
    const { renderer, pixel } = canvasFor(first)
    const second = createEditor({ graph: new SceneGraph(sameIds()) })
    cleanups.push(() => second.dispose())
    griddedFrame(first)
    const blue = griddedFrame(second)
    blue.source.fig.rawNodeFields = {
      layoutGrids: [{ ...FILLING_GRID, color: { r: 0, g: 0, b: 1, a: 1 } }]
    }
    const draw = (editor: Editor) =>
      renderer.renderFromEditorState(
        editor.state,
        editor.graph,
        null,
        SIZE,
        SIZE,
        false,
        'overlays'
      )
    draw(first)
    expect(pixel(50, 40)).toEqual([255, 0, 0, 255])
    draw(second)
    expect(pixel(50, 40)).toEqual([0, 0, 255, 255])
  })

  test('a gridded frame inside a boolean operation shows no grid', () => {
    const editor = createEditor()
    const { draw, pixel } = canvasFor(editor)
    const union = editor.graph.createNode('BOOLEAN_OPERATION', editor.state.currentPageId, {
      x: 20,
      y: 20,
      width: 60,
      height: 40
    })
    const operand = editor.graph.createNode('FRAME', union.id, { width: 60, height: 40, fills: [] })
    operand.source.fig.rawNodeFields = { layoutGrids: [FILLING_GRID] }
    draw()
    expect(pixel(50, 40)[3]).toBe(0)
  })

  test('a PNG export of a gridded frame has no grid', () => {
    const editor = createEditor()
    const { renderer } = canvasFor(editor)
    const frame = griddedFrame(editor)
    editor.graph.updateNode(frame.id, { fills: [paint(WHITE)] })
    const png = expectDefined(
      renderNodesToImage(ck, renderer, editor.graph, editor.state.currentPageId, [frame.id], {
        scale: 1,
        format: 'PNG'
      }),
      'png'
    )
    const image = expectDefined(ck.MakeImageFromEncoded(png), 'image')
    cleanups.push(() => image.delete())
    const pixels = expectDefined(
      image.readPixels(0, 0, {
        width: image.width(),
        height: image.height(),
        alphaType: ck.AlphaType.Unpremul,
        colorType: ck.ColorType.RGBA_8888,
        colorSpace: ck.ColorSpace.SRGB
      }),
      'pixels'
    )
    expect(new Set(pixels)).toEqual(new Set([255]))
  })

  test('toggling guides renders no tile again', () => {
    const editor = createEditor()
    const { renderer, draw, pixel } = canvasFor(editor)
    griddedFrame(editor)
    const settle = () => {
      for (let frame = 0; frame < 30; frame++) {
        draw('scene')
        if (!renderer.tiledScenePending && !renderer.tiledSceneBackgroundPending) return
      }
      throw new Error('tiles never settled')
    }
    settle()
    const rendered = renderer.tiledScene.visibleTilesRendered
    expect(rendered).toBeGreaterThan(0)
    for (const showGuides of [false, true]) {
      editor.state.showGuides = showGuides
      editor.requestRepaint()
      settle()
      draw()
    }
    expect(pixel(50, 40)).toEqual([255, 0, 0, 255])
    expect(renderer.tiledScene.visibleTilesRendered).toBe(rendered)
  })
})
