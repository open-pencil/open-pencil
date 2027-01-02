import { describe, expect, test } from 'bun:test'

import { autoFrame, fr, gridFrame, rect } from '#core-tests/helpers/layout'

import { computeLayout } from '@open-pencil/core/layout'
import { SceneGraph, type GridTrack, type SceneNode } from '@open-pencil/scene-graph'
import { firstPageId } from '@open-pencil/test-support/scene'

import { withTextMeasurer } from '#core/layout/text/measurement'

// Sizes Figma desktop gives the same cells (2026-12-29).

const hug: GridTrack = { sizing: 'AUTO', value: 0 }

const FILLS_BOTH = { layoutGrow: 1, layoutAlignSelf: 'STRETCH' } as const
const PADDED = { paddingLeft: 4, paddingRight: 4, paddingTop: 4, paddingBottom: 4, itemSpacing: 6 }

interface Tracks {
  columns: GridTrack[]
  rows: GridTrack[]
}

/** The size a layer that fills the first cell of a 300 × 200 grid gets. */
function cellSize(
  { columns, rows }: Tracks,
  build: (graph: SceneGraph, gridId: string) => SceneNode
) {
  const graph = new SceneGraph()
  const grid = gridFrame(graph, firstPageId(graph), columns, rows, { width: 300, height: 200 })
  const layer = build(graph, grid.id)
  graph.updateNode(layer.id, FILLS_BOTH)
  computeLayout(graph, grid.id)
  const { width, height } = graph.getNode(layer.id) ?? layer
  return [width, height]
}

/** A padded auto layout holding a 10 × 12 layer and a 20 × 22 one with `inner` applied. */
function stack(layoutMode: 'HORIZONTAL' | 'VERTICAL', inner: Partial<SceneNode> = {}) {
  return (graph: SceneGraph, gridId: string) => {
    const frame = autoFrame(graph, gridId, { layoutMode, width: 60, height: 60, ...PADDED })
    rect(graph, frame.id, 10, 12)
    rect(graph, frame.id, 20, 22, inner)
    return frame
  }
}

const fittingColumn: Tracks = { columns: [hug, fr()], rows: [fr()] }
const fittingRow: Tracks = { columns: [fr()], rows: [hug, fr()] }

describe('a track that fits a layer filling it', () => {
  test('takes the size of its auto layout', () => {
    expect(cellSize(fittingColumn, stack('HORIZONTAL'))).toEqual([44, 200])
    expect(cellSize(fittingRow, stack('VERTICAL'))).toEqual([300, 48])
  })

  test('takes the padding alone where a layer fills along the auto layout', () => {
    expect(cellSize(fittingColumn, stack('HORIZONTAL', { layoutGrow: 1 }))).toEqual([8, 200])
    expect(cellSize(fittingRow, stack('VERTICAL', { layoutGrow: 1 }))).toEqual([300, 8])
  })

  test('leaves out a layer that fills across the auto layout, but for its minimum', () => {
    const across = { layoutAlignSelf: 'STRETCH' } as const
    expect(cellSize(fittingColumn, stack('VERTICAL', across))).toEqual([18, 200])
    expect(cellSize(fittingColumn, stack('VERTICAL', { ...across, minWidth: 15 }))).toEqual([
      23, 200
    ])
  })

  test('takes the height its text wraps to at the width of the column', () => {
    const text = (graph: SceneGraph, gridId: string) =>
      graph.createNode('TEXT', gridId, { text: 'wraps', width: 30, textAutoResize: 'HEIGHT' })
    const measure = (_: SceneNode, maxWidth?: number) => ({
      width: Math.min(maxWidth ?? 600, 600),
      height: Math.ceil(600 / (maxWidth ?? 600)) * 10
    })
    withTextMeasurer(measure, () => {
      expect(cellSize(fittingRow, text)).toEqual([300, 20])
      expect(cellSize({ columns: [fr(), fr()], rows: [hug, fr()] }, text)).toEqual([150, 40])
    })
  })

  test('grows past the layer beside it once its column wraps the content', () => {
    const wrapping = (graph: SceneGraph, gridId: string) => {
      const frame = autoFrame(graph, gridId, {
        layoutWrap: 'WRAP',
        counterAxisSpacing: 10,
        width: 220
      })
      for (let index = 0; index < 2; index++) rect(graph, frame.id, 100, 0)
      rect(graph, gridId, 10, 4)
      return frame
    }
    const tracks = { columns: [fr(), fr()], rows: [hug, hug] }
    expect(cellSize(tracks, wrapping)[1]).toBe(10)
  })

  test('is a share where the layer needs nothing', () => {
    expect(cellSize(fittingColumn, (graph, id) => rect(graph, id, 40, 20))).toEqual([150, 200])
    expect(cellSize(fittingRow, (graph, id) => autoFrame(graph, id))).toEqual([300, 100])
  })
})
