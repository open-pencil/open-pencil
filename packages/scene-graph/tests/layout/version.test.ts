import { expect, test } from 'bun:test'

import { SceneGraph, type SceneNode } from '@open-pencil/scene-graph'

function legacyRow() {
  const graph = new SceneGraph()
  const row = graph.createNode('FRAME', graph.getPages()[0].id, {
    layoutMode: 'HORIZONTAL',
    shrinksPastPadding: true
  })
  const flag = () => graph.getNode(row.id)?.shrinksPastPadding
  return { graph, row, flag }
}

test('removing auto layout drops the legacy layout version, so auto layout added later is new', () => {
  for (const mode of ['NONE', 'GRID'] satisfies SceneNode['layoutMode'][]) {
    const { graph, row, flag } = legacyRow()
    graph.updateNode(row.id, { layoutMode: mode })
    graph.updateNode(row.id, { layoutMode: 'HORIZONTAL' })
    expect(flag()).toBe(false)
  }
})

test('a previewed removal drops it too', () => {
  const { graph, row, flag } = legacyRow()
  graph.updateNodePreview(row.id, { layoutMode: 'NONE' })
  expect(flag()).toBe(false)
})

test('switching the direction keeps the legacy layout version', () => {
  const { graph, row, flag } = legacyRow()
  graph.updateNode(row.id, { layoutMode: 'VERTICAL' })
  expect(flag()).toBe(true)
})

test('a write that sets the layout version with the mode keeps the version it sets', () => {
  const { graph, row, flag } = legacyRow()
  graph.updateNode(row.id, { layoutMode: 'NONE', shrinksPastPadding: true })
  expect(flag()).toBe(true)
})
