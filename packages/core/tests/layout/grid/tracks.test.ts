import { describe, expect, test } from 'bun:test'

import { fixed, fr, gridFrame, rect } from '#core-tests/helpers/layout'

import { cellContent, computeLayout } from '@open-pencil/core/layout'
import { SceneGraph, type GridTrack, type SceneNode } from '@open-pencil/scene-graph'
import { firstPageId } from '@open-pencil/test-support/scene'

import { gridTrackSizes } from '#core/layout/grid/tree'

// Sizes and places Figma desktop gives the same grids (2026-12-27).

const hug: GridTrack = { sizing: 'AUTO', value: 0 }

interface Child {
  width: number
  height?: number
  /** Row, column, and columns spanned, counted from 1. */
  cell: [row: number, column: number, columnSpan?: number]
  overrides?: Partial<SceneNode>
}

/** A 300 × 200 grid with gaps of 10: its column widths, and each layer's corner. */
function laidOut(columns: GridTrack[], rows: GridTrack[], children: Child[]) {
  const graph = new SceneGraph()
  const frame = gridFrame(graph, firstPageId(graph), columns, rows, {
    width: 300,
    height: 200,
    gridColumnGap: 10,
    gridRowGap: 10
  })
  for (const { width, height = 10, cell, overrides } of children) {
    const [row, column, columnSpan = 1] = cell
    const child = rect(graph, frame.id, width, height)
    graph.updateNode(child.id, {
      gridPosition: { row, column, rowSpan: 1, columnSpan },
      ...overrides
    })
  }
  computeLayout(graph, frame.id)
  const round = (value: number) => Math.round(value * 10) / 10
  return {
    columns: gridTrackSizes(graph, frame, 'column', cellContent(graph, frame)).map(round),
    at: graph.getChildren(frame.id).map(({ x, y }) => [round(x), round(y)])
  }
}

describe('grid track sizes', () => {
  test('shares keep their part of the room when their content is wider', () => {
    const grid = laidOut(
      [fr(), fr()],
      [fr()],
      [
        { width: 220, cell: [1, 1] },
        { width: 10, cell: [1, 2] }
      ]
    )
    expect(grid).toEqual({
      columns: [145, 145],
      at: [
        [0, 0],
        [155, 0]
      ]
    })
  })

  test('shares that add up to less than one still take all the room', () => {
    const grid = laidOut(
      [fr(0.25), fr(0.25), fixed(20)],
      [fr(0.5), fr(0.25)],
      [
        { width: 10, cell: [1, 1] },
        { width: 10, cell: [2, 2] },
        { width: 10, cell: [1, 3] }
      ]
    )
    expect(grid).toEqual({
      columns: [130, 130, 20],
      at: [
        [0, 0],
        [140, 136.7],
        [280, 0]
      ]
    })
  })

  test('columns that fit their content leave the room they do not need', () => {
    const grid = laidOut(
      [hug, hug],
      [fr()],
      [
        { width: 30, cell: [1, 1] },
        { width: 40, cell: [1, 2] }
      ]
    )
    expect(grid).toEqual({
      columns: [30, 40],
      at: [
        [0, 0],
        [40, 0]
      ]
    })
  })

  test('columns under a layer that spans them share its width', () => {
    const grid = laidOut(
      [hug, hug, fr()],
      [fr(), fr()],
      [
        { width: 160, cell: [1, 1, 2] },
        { width: 10, cell: [2, 2] },
        { width: 10, cell: [2, 3] }
      ]
    )
    expect(grid).toEqual({
      columns: [140, 10, 130],
      at: [
        [0, 0],
        [150, 105],
        [170, 105]
      ]
    })
    const around = laidOut(
      [hug, fixed(40), hug],
      [fr(), fr()],
      [
        { width: 160, cell: [1, 1, 3] },
        { width: 10, cell: [2, 1] },
        { width: 10, cell: [2, 3] }
      ]
    )
    expect(around.columns).toEqual([50, 40, 50])
  })

  test('a layer that also spans a share adds nothing to the column beside it', () => {
    const grid = laidOut(
      [hug, fr(), fr()],
      [fr(), fr()],
      [
        { width: 200, cell: [1, 1, 2] },
        { width: 10, cell: [2, 2] },
        { width: 10, cell: [2, 3] }
      ]
    )
    expect(grid).toEqual({
      columns: [0, 140, 140],
      at: [
        [0, 0],
        [10, 105],
        [160, 105]
      ]
    })
  })

  test('a column with no content to fit is one share', () => {
    const beside = (child: Partial<Child>) =>
      laidOut(
        [hug, hug, fr()],
        [fr()],
        [
          { width: 30, cell: [1, 1] },
          { width: 20, cell: [1, 2], ...child },
          { width: 10, cell: [1, 3] }
        ]
      ).columns
    expect(beside({})).toEqual([30, 20, 230])
    expect(beside({ overrides: { visible: false } })).toEqual([30, 125, 125])
    expect(beside({ overrides: { layoutPositioning: 'ABSOLUTE' } })).toEqual([30, 125, 125])
    expect(beside({ overrides: { layoutGrow: 1 } })).toEqual([30, 125, 125])
    expect(laidOut([hug, fr(2)], [fr()], [{ width: 10, cell: [1, 2] }]).columns).toEqual([
      96.7, 193.3
    ])
    const rows = laidOut(
      [fr()],
      [hug, hug, fr()],
      [
        { width: 10, height: 30, cell: [1, 1] },
        { width: 10, cell: [3, 1] }
      ]
    )
    expect(rows.at).toEqual([
      [0, 0],
      [0, 125]
    ])
  })

  test('a layer turned off the axes keeps its size, so its column fits it even when it would fill', () => {
    const turned = { width: 30, cell: [1, 1], overrides: { rotation: 45, layoutGrow: 1 } } as Child
    // Its box is (30 + 10) / √2 wide.
    expect(laidOut([hug, fr()], [fr()], [turned]).columns).toEqual([28.3, 261.7])
  })

  test('a grid without layers has sizes too', () => {
    expect(laidOut([hug, fr(), fixed(40)], [fr()], []).columns).toEqual([120, 120, 40])
  })

  test('content wider than the grid leaves the shares nothing', () => {
    const grid = laidOut(
      [hug, fr()],
      [fr()],
      [
        { width: 400, cell: [1, 1] },
        { width: 10, cell: [1, 2] }
      ]
    )
    expect(grid).toEqual({
      columns: [400, 0],
      at: [
        [0, 0],
        [410, 0]
      ]
    })
  })
})
