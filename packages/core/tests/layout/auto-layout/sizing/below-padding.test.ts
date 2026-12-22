import { describe, expect, test } from 'bun:test'

import { SceneGraph, type SceneNode } from '@open-pencil/scene-graph'

import { computeAllLayouts } from '#core/layout'

type Fields = Partial<SceneNode>

const FILL_ROW = {
  layoutMode: 'HORIZONTAL',
  primaryAxisSizing: 'FIXED',
  counterAxisSizing: 'FIXED',
  layoutGrow: 1,
  layoutAlignSelf: 'STRETCH'
} satisfies Fields

function track(shrinksPastPadding: boolean, padded: Fields = {}) {
  const graph = new SceneGraph()
  const page = graph.getPages()[0]
  const row = graph.createNode('FRAME', page.id, {
    width: 186,
    height: 14,
    layoutMode: 'HORIZONTAL',
    primaryAxisSizing: 'FIXED',
    counterAxisSizing: 'FIXED',
    counterAxisAlign: 'CENTER',
    paddingTop: 2,
    paddingRight: 2,
    paddingBottom: 2,
    paddingLeft: 2,
    shrinksPastPadding
  })
  const marks = graph.createNode('FRAME', row.id, {
    ...FILL_ROW,
    width: 40,
    height: 40,
    itemSpacing: 10,
    paddingTop: 10,
    paddingRight: 10,
    paddingBottom: 10,
    paddingLeft: 10,
    maxWidth: 100,
    shrinksPastPadding,
    ...padded
  })
  graph.createNode('RECTANGLE', marks.id, {
    width: 89,
    height: 10,
    layoutPositioning: 'ABSOLUTE',
    horizontalConstraint: 'STRETCH',
    verticalConstraint: 'STRETCH'
  })
  const bar = graph.createNode('FRAME', row.id, {
    ...FILL_ROW,
    width: 40,
    height: 40,
    itemSpacing: 2,
    counterAxisAlign: 'CENTER',
    shrinksPastPadding
  })
  computeAllLayouts(graph, page.id)
  const box = (id: string) => {
    const node = graph.getNode(id) as SceneNode
    return [node.x, node.y, node.width, node.height]
  }
  return { marks: box(marks.id), bar: box(bar.id) }
}

function frameWithChild(frame: Fields, child: Fields = {}) {
  const graph = new SceneGraph()
  const page = graph.getPages()[0]
  const parent = graph.createNode('FRAME', page.id, {
    primaryAxisSizing: 'FIXED',
    counterAxisSizing: 'FIXED',
    shrinksPastPadding: true,
    ...frame
  })
  const node = graph.createNode('RECTANGLE', parent.id, { width: 11, height: 25, ...child })
  computeAllLayouts(graph, page.id)
  const placed = graph.getNode(node.id) as SceneNode
  return { x: placed.x, y: placed.y, width: placed.width }
}

function sharedRow(frame: Fields) {
  const graph = new SceneGraph()
  const page = graph.getPages()[0]
  const column = graph.createNode('FRAME', page.id, {
    layoutMode: 'VERTICAL',
    primaryAxisSizing: 'FIXED',
    counterAxisSizing: 'FIXED',
    width: 100,
    height: 100
  })
  const row = graph.createNode('FRAME', column.id, {
    layoutMode: 'HORIZONTAL',
    primaryAxisSizing: 'FIXED',
    counterAxisSizing: 'FIXED',
    height: 50,
    paddingLeft: 30,
    paddingRight: 30,
    shrinksPastPadding: true,
    ...frame
  })
  const fill = graph.createNode('FRAME', row.id, { width: 10, height: 10, layoutGrow: 1 })
  computeAllLayouts(graph, page.id)
  const box = (id: string) => {
    const node = graph.getNode(id) as SceneNode
    return [node.x, node.width]
  }
  return { row: box(row.id), fill: box(fill.id) }
}

const NARROW_COLUMN = {
  layoutMode: 'VERTICAL',
  width: 34,
  height: 46,
  paddingTop: 14,
  paddingRight: 22,
  paddingBottom: 24,
  paddingLeft: 22
} satisfies Fields

describe('a frame Figma saved before auto layout version 1', () => {
  test('fills its share and its row’s height below its own padding', () => {
    expect(track(true)).toEqual({ marks: [2, 2, 91, 10], bar: [93, 2, 91, 10] })
  })

  test('with padding that fits, fills the same share', () => {
    const padding = { paddingTop: 2, paddingRight: 2, paddingBottom: 2, paddingLeft: 2 }
    expect(track(true, padding)).toEqual({ marks: [2, 2, 91, 10], bar: [93, 2, 91, 10] })
  })

  test('hugging across, still holds its padding there', () => {
    const graph = new SceneGraph()
    const page = graph.getPages()[0]
    const frame = graph.createNode('FRAME', page.id, {
      ...FILL_ROW,
      layoutGrow: 0,
      layoutAlignSelf: 'AUTO',
      counterAxisSizing: 'HUG',
      width: 40,
      height: 1,
      paddingTop: 10,
      paddingBottom: 10,
      shrinksPastPadding: true
    })
    graph.createNode('RECTANGLE', frame.id, { width: 5, height: 5 })
    computeAllLayouts(graph, page.id)
    expect(graph.getNode(frame.id)?.height).toBe(25)
  })

  test('shares a row equally with a Fill sibling padded differently', () => {
    const graph = new SceneGraph()
    const page = graph.getPages()[0]
    const row = graph.createNode('FRAME', page.id, {
      layoutMode: 'HORIZONTAL',
      primaryAxisSizing: 'FIXED',
      counterAxisSizing: 'FIXED',
      width: 100,
      height: 20,
      shrinksPastPadding: true
    })
    const fill = { ...FILL_ROW, width: 10, height: 20, shrinksPastPadding: true }
    const padded = graph.createNode('FRAME', row.id, { ...fill, paddingLeft: 20, paddingRight: 20 })
    const plain = graph.createNode('FRAME', row.id, fill)
    computeAllLayouts(graph, page.id)
    expect([graph.getNode(padded.id)?.width, graph.getNode(plain.id)?.width]).toEqual([50, 50])
  })

  test('at a fixed width below its padding, centres its children in the room it lacks', () => {
    expect(frameWithChild({ ...NARROW_COLUMN, counterAxisAlign: 'CENTER' })).toMatchObject({
      x: 11.5,
      y: 14
    })
  })

  test('at a fixed width below its padding, starts its children at the padding', () => {
    expect(frameWithChild({ ...NARROW_COLUMN, counterAxisAlign: 'MIN' }).x).toBe(22)
  })

  test('at a fixed width below its padding, ends its children where the padding ends', () => {
    expect(frameWithChild({ ...NARROW_COLUMN, counterAxisAlign: 'MAX' }).x).toBe(1)
  })

  test('a height saved a float step below its padding leaves its children where they were', () => {
    const column = {
      layoutMode: 'VERTICAL',
      width: 111.5,
      height: 3.99998,
      paddingTop: 2,
      paddingRight: 8,
      paddingBottom: 2,
      paddingLeft: 8,
      primaryAxisAlign: 'CENTER'
    } as const
    expect(frameWithChild(column, { width: 95.5, height: 0 }).y).toBe(2)
  })

  test('right to left, starts a row where the right padding starts', () => {
    const row = { ...NARROW_COLUMN, layoutMode: 'HORIZONTAL', layoutDirection: 'RTL' } as const
    expect(frameWithChild(row).x).toBe(1)
  })

  test('in a grid cell narrower than its padding, fills the cell', () => {
    const graph = new SceneGraph()
    const page = graph.getPages()[0]
    const grid = graph.createNode('FRAME', page.id, {
      layoutMode: 'GRID',
      width: 20,
      height: 40,
      primaryAxisSizing: 'FIXED',
      counterAxisSizing: 'FIXED',
      gridTemplateColumns: [{ sizing: 'FR', value: 1 }],
      gridTemplateRows: [{ sizing: 'FR', value: 1 }]
    })
    const cell = graph.createNode('FRAME', grid.id, {
      ...FILL_ROW,
      width: 5,
      height: 40,
      paddingLeft: 16,
      paddingRight: 16,
      counterAxisAlign: 'CENTER',
      primaryAxisAlign: 'CENTER',
      shrinksPastPadding: true
    })
    const inner = graph.createNode('RECTANGLE', cell.id, { width: 4, height: 4 })
    computeAllLayouts(graph, page.id)
    expect(graph.getNode(cell.id)?.width).toBe(20)
    expect(graph.getNode(inner.id)?.x).toBe(8)
  })

  test.each([20, 80])(
    'at %i percent of its parent, lays out as it would saved at that width',
    (percent) => {
      const shared = sharedRow({ width: 100, relativeWidth: { percent, basis: 'PARENT' } })
      expect(shared).toEqual(sharedRow({ width: percent }))
    }
  )
})

describe('a frame laid out by auto layout version 1 holds its padding', () => {
  test('across the row it fills, and in the share it starts from', () => {
    const { marks, bar } = track(false)
    expect([marks[0], marks[2], marks[3]]).toEqual([2, 100, 20])
    expect([bar[0], bar[2]]).toEqual([102, 82])
  })

  test('with padding that fits, its share still starts from the padding', () => {
    const padding = { paddingTop: 2, paddingRight: 2, paddingBottom: 2, paddingLeft: 2 }
    const { marks, bar } = track(false, padding)
    expect([marks[2], bar[0], bar[2]]).toEqual([93, 95, 89])
  })
})
