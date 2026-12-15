import { expect, test } from 'bun:test'

import { SceneGraph } from '@open-pencil/scene-graph'
import { keepUsedMainComponents } from '@open-pencil/scene-graph/instances'

test('a used set deleted with one of its variants is kept whole, every layer in it', () => {
  const graph = new SceneGraph()
  const page = graph.getPages()[0].id
  const set = graph.createNode('COMPONENT_SET', page, { name: 'Chip' })
  const small = graph.createNode('COMPONENT', set.id, { name: 'Size=Small' })
  const large = graph.createNode('COMPONENT', set.id, { name: 'Size=Large' })
  const label = graph.createNode('TEXT', large.id, { name: 'Label' })
  graph.createInstance(large.id, graph.addPage('Screens').id, { name: 'Use' })
  const kept = keepUsedMainComponents(graph, [set.id, large.id])
  expect(graph.getChildren(set.id).map((node) => node.id)).toEqual([small.id, large.id])
  expect(graph.getNode(set.id)?.deletedFrom).toEqual([page])
  expect([...kept].sort()).toEqual([set.id, small.id, large.id, label.id].sort())
})

test('a component kept inside another kept one stays in it', () => {
  const graph = new SceneGraph()
  const page = graph.getPages()[0].id
  const screens = graph.addPage('Screens').id
  const frame = graph.createNode('FRAME', page, { name: 'Panel' })
  const card = graph.createNode('COMPONENT', frame.id, { name: 'Card' })
  const icon = graph.createNode('COMPONENT', card.id, { name: 'Icon' })
  graph.createInstance(icon.id, screens, { name: 'Icon use' })
  const set = graph.createNode('COMPONENT_SET', page, { name: 'Tile' })
  const tile = graph.createNode('COMPONENT', set.id, { name: 'Kind=Card' })
  graph.createInstance(card.id, tile.id, { name: 'Card use' })
  graph.createInstance(tile.id, screens, { name: 'Tile use' })
  keepUsedMainComponents(graph, [frame.id, set.id])
  expect(graph.getNode(icon.id)?.parentId).toBe(card.id)
  expect(graph.getNode(icon.id)?.deletedFrom).toEqual([])
  const internal = graph.getPages(true).find((each) => each.internalOnly)?.id
  expect(graph.getNode(card.id)?.parentId).toBe(internal)
  expect(graph.getNode(set.id)?.parentId).toBe(internal)
})
