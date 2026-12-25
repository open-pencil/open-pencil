import { describe, expect, test } from 'bun:test'

import { RED, WHITE } from '#core-tests/helpers/patterns'
import { surfacePixels } from '#core-tests/helpers/pixels'

import { createEditor } from '@open-pencil/core'
import { SkiaRenderer } from '@open-pencil/core/canvas'
import { getCanvasKit } from '@open-pencil/core/canvaskit'
import type { SceneNode } from '@open-pencil/scene-graph'
import { MAX_LAYOUT_GUIDE_LINES } from '@open-pencil/scene-graph/layout'
import { createDefaultNode } from '@open-pencil/scene-graph/node-defaults'
import { expectDefined } from '@open-pencil/test-support/assert'
import { paint } from '@open-pencil/test-support/paints'

import { layoutGridShapes } from '#core/canvas/layout-grids'

function nodeWithLayoutGrids(layoutGrids: unknown[]): SceneNode {
  const node = createDefaultNode(() => 'frame', 'FRAME', { width: 240, height: 160 })
  node.source.fig.rawNodeFields = { layoutGrids }
  return node
}

/** Every rectangle a frame's grids fill, in its space. */
const gridRects = (node: SceneNode) => layoutGridShapes(node).flatMap(({ rects }) => rects)

describe('layout grid rendering', () => {
  test('the editor draws a raw grid over the artwork in front of it, clipped by its parent', async () => {
    const ck = await getCanvasKit()
    const renderer = new SkiaRenderer(ck, expectDefined(ck.MakeSurface(100, 100)))
    const editor = createEditor()
    try {
      const graph = editor.graph
      const parent = graph.createNode('FRAME', editor.state.currentPageId, {
        x: 16,
        y: 20,
        width: 40,
        height: 60,
        clipsContent: true,
        // A layer's opacity leaves its grid as it is.
        opacity: 0.2
      })
      const owner = graph.createNode('FRAME', parent.id, { width: 80, height: 60, fills: [] })
      owner.source.fig.rawNodeFields = {
        layoutGrids: [{ pattern: 'GRID', type: 'STRETCH', sectionSize: 1, color: RED }]
      }
      graph.createNode('RECTANGLE', parent.id, {
        x: 20,
        width: 6,
        height: 60,
        fills: [paint(WHITE)]
      })
      // A later sibling of the parent, drawn over all of it.
      graph.createNode('RECTANGLE', editor.state.currentPageId, {
        x: parent.x + 4,
        y: parent.y,
        width: 4,
        height: 60,
        fills: [paint(WHITE)]
      })
      const draw = () =>
        renderer.renderFromEditorState(editor.state, graph, null, 100, 100, false, 'overlays')
      const pixel = (x: number) =>
        surfacePixels(ck, renderer.surface).at(parent.x + x, parent.y + 10)
      draw()
      expect(pixel(10)).toEqual([255, 0, 0, 255])
      expect(pixel(22)).toEqual([255, 0, 0, 255]) // over the rectangle
      expect(pixel(5)).toEqual([255, 0, 0, 255]) // over the later sibling
      expect(pixel(50)[3]).toBe(0) // outside the clipping parent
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
    const grid = { alignment: 'STRETCH', sectionSize: 20, count: 2, color: RED }

    expect(gridRects(nodeWithLayoutGrids([{ ...grid, visible: true }]))).toHaveLength(2)
    expect(gridRects(nodeWithLayoutGrids([{ ...grid, visible: false }]))).toEqual([])
  })

  test('draws a square grid with no more lines than any other guide', () => {
    const node = nodeWithLayoutGrids([
      {
        pattern: 'GRID',
        alignment: 'STRETCH',
        visible: true,
        color: { r: 1, g: 0, b: 0, a: 0.1 },
        sectionSize: 0.001
      }
    ])

    // Both directions reach the cap at this spacing.
    expect(gridRects(node)).toHaveLength(2 * MAX_LAYOUT_GUIDE_LINES)
  })
})
