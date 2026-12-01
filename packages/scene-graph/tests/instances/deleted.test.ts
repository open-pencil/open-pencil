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
