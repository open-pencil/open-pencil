import { describe, expect, test } from 'bun:test'

import { pixelAt } from '#core-tests/canvas/renderer/tiles/helpers'
import { RED, WHITE, solid } from '#core-tests/helpers/patterns'

import { createEditor } from '@open-pencil/core'
import { SkiaRenderer } from '@open-pencil/core/canvas'
import { getCanvasKit } from '@open-pencil/core/canvaskit'
import type { SceneNode } from '@open-pencil/scene-graph'
import { createDefaultNode } from '@open-pencil/scene-graph/node-defaults'
import { expectDefined } from '@open-pencil/test-support/assert'

import { layoutGridShapes } from '#core/canvas/layout-grids'

function nodeWithLayoutGrids(layoutGrids: unknown[]): SceneNode {
  const node = createDefaultNode(() => 'frame', 'FRAME', { width: 240, height: 160 })
  node.source.fig.rawNodeFields = { layoutGrids }
  return node
}

/** Every rectangle a frame's grids fill, in its space. */
const gridRects = (node: SceneNode) => layoutGridShapes(node).flatMap(({ rects }) => rects)

describe('layout grid rendering', () => {
  test('the editor clips a raw grid to its mask and to the ink in front of it', async () => {
    const ck = await getCanvasKit()
    const renderer = new SkiaRenderer(ck, expectDefined(ck.MakeSurface(100, 100)))
    const editor = createEditor()
    try {
      const graph = editor.graph
      const parent = graph.createNode('FRAME', editor.state.currentPageId, {
        x: 16,
        y: 20,
        width: 80,
        height: 60
      })
      graph.createNode('RECTANGLE', parent.id, {
        x: 6,
        y: 5,
        width: 28,
        height: 45,
        isMask: true,
        maskType: 'ALPHA',
        fills: [solid(WHITE)]
      })
      const owner = graph.createNode('FRAME', parent.id, { width: 80, height: 60, fills: [] })
      owner.source.fig.rawNodeFields = {
        layoutGrids: [{ pattern: 'GRID', type: 'STRETCH', sectionSize: 1, color: RED }]
      }
      const ink = graph.createNode('RECTANGLE', parent.id, {
        x: 20,
        width: 6,
        height: 60,
        fills: [solid(WHITE)]
      })
      const draw = () =>
        renderer.renderFromEditorState(editor.state, graph, null, 100, 100, false, 'overlays')
      const pixel = (x: number) => pixelAt(ck, renderer.surface, parent.x + x, parent.y + 10)
      draw()
      expect(pixel(10)).toEqual([255, 0, 0, 255])
      expect(pixel(3)[3]).toBe(0) // outside the mask
      expect(pixel(22)[3]).toBe(0) // covered by the rectangle
      graph.updateNode(ink.id, { visible: false })
      editor.requestRender()
      draw()
      expect(pixel(22)).toEqual([255, 0, 0, 255])
      editor.state.showGuides = false
      draw()
      expect(pixel(10)[3]).toBe(0)
    } finally {
      editor.dispose()
      renderer.destroy()
    }
  })

  test('renders Figma plugin column grids', () => {
    const node = nodeWithLayoutGrids([
      {
        pattern: 'COLUMNS',
        visible: true,
        color: { r: 1, g: 0, b: 0, a: 0.1 },
        sectionSize: 48,
        gutterSize: 16,
        alignment: 'MIN',
        count: 4,
        offset: 16
      }
    ])

    const drawn = gridRects(node)

    expect(drawn).toHaveLength(4)
    expect(drawn[0]).toEqual([16, 0, 64, 160])
    expect(drawn[3]).toEqual([208, 0, 256, 160])
  })

  // Figma drops a file's guide without an alignment; the raw records the canvas falls back to
  // still hold it, and follow the same rule.
  test('draws no raw guide that the import dropped for lacking an alignment', () => {
    const node = nodeWithLayoutGrids([
      { pattern: 'COLUMNS', visible: true, color: { r: 1, g: 0, b: 0, a: 0.1 }, count: 3 }
    ])

    const drawn = gridRects(node)

    expect(drawn).toEqual([])
  })

  test('renders stretched column grids', () => {
    const node = nodeWithLayoutGrids([
      {
        pattern: 'COLUMNS',
        visible: true,
        color: { r: 1, g: 0, b: 0, a: 0.1 },
        gutterSize: 10,
        alignment: 'STRETCH',
        count: 3,
        offset: 15
      }
    ])

    const drawn = gridRects(node)

    expect(drawn).toEqual([
      [15, 0, 78.33333333333334, 160],
      [88.33333333333334, 0, 151.66666666666669, 160],
      [161.66666666666669, 0, 225.00000000000003, 160]
    ])
  })

  test('renders Kiwi row grids', () => {
    const node = nodeWithLayoutGrids([
      {
        pattern: 'STRIPES',
        axis: 'Y',
        visible: true,
        color: { r: 0, g: 0, b: 1, a: 0.2 },
        sectionSize: 20,
        gutterSize: 10,
        type: 'MIN',
        numSections: 2,
        offset: 5
      }
    ])

    const drawn = gridRects(node)

    expect(drawn).toEqual([
      [0, 5, 240, 25],
      [0, 35, 240, 55]
    ])
  })

  test('skips malformed square grids', () => {
    const node = nodeWithLayoutGrids([{ pattern: 'GRID', alignment: 'STRETCH', sectionSize: 0 }])

    const drawn = gridRects(node)

    expect(drawn).toEqual([])
  })

  test('skips hidden grids', () => {
    const node = nodeWithLayoutGrids([{ visible: false, sectionSize: 20, count: 2 }])

    const drawn = gridRects(node)

    expect(drawn).toEqual([])
  })

  test('draws a square grid with no more lines than any other guide', () => {
    const node = nodeWithLayoutGrids([
      { pattern: 'GRID', visible: true, color: { r: 1, g: 0, b: 0, a: 0.1 }, sectionSize: 0.001 }
    ])

    const drawn = gridRects(node)

    expect(drawn.length).toBeLessThanOrEqual(20_000)
  })
})
