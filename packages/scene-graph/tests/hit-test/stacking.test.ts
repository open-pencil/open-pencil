import { describe, expect, test } from 'bun:test'

import { SceneGraph } from '@open-pencil/scene-graph'
import { paintOrder } from '@open-pencil/scene-graph/layout'
import { SOLID_FILL } from '@open-pencil/test-support/scene'

/** A row of two squares overlapping by 20, stacked first on top or last on top. */
function overlappingRow(firstOnTop: boolean) {
  const graph = new SceneGraph()
  const row = graph.createNode('FRAME', graph.getPages()[0].id, {
    width: 60,
    height: 40,
    layoutMode: 'HORIZONTAL',
    itemSpacing: -20,
    itemReverseZIndex: firstOnTop
  })
  const first = graph.createNode('RECTANGLE', row.id, {
    name: 'first',
    width: 40,
    height: 40,
    fills: [SOLID_FILL]
  })
  const last = graph.createNode('RECTANGLE', row.id, {
    name: 'last',
    x: 20,
    width: 40,
    height: 40,
    fills: [SOLID_FILL]
  })
  return { graph, row, first, last }
}

describe('stacking', () => {
  test('draws an auto layout frame’s children last to first when it stacks the first on top', () => {
    const { row, first, last } = overlappingRow(true)
    expect(paintOrder(row)).toEqual([last.id, first.id])
  })

  test('means nothing outside auto layout', () => {
    const { graph, row, first, last } = overlappingRow(true)
    graph.updateNode(row.id, { layoutMode: 'NONE' })
    expect(paintOrder(row)).toEqual([first.id, last.id])
  })

  test('picks the layer drawn on top where layers overlap', () => {
    expect(overlappingRow(false).graph.hitTestDeep(30, 20)?.name).toBe('last')
    expect(overlappingRow(true).graph.hitTestDeep(30, 20)?.name).toBe('first')
  })
})
