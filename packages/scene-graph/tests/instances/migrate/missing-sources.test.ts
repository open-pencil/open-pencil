import { expect, test } from 'bun:test'

import { SceneGraph } from '@open-pencil/scene-graph'
import {
  getLayerOverride,
  isLegacyInstanceLayer,
  migrateInstanceLayers
} from '@open-pencil/scene-graph/instances'
import { deserializeInstanceOverrideState } from '@open-pencil/scene-graph/instances/overrides'

test('an override of a layer whose source is gone does not keep its instance in the earlier shape', () => {
  const graph = new SceneGraph()
  const page = graph.getPages()[0].id
  const card = graph.createNode('COMPONENT', page, { name: 'Card' })
  const label = graph.createNode('RECTANGLE', card.id, { name: 'Label' })
  const instance = graph.createNode('INSTANCE', page, { componentId: card.id })
  const layer = (name: string, componentId: string, opacity: number) =>
    graph.createNode('RECTANGLE', instance.id, { name, componentId, opacity })
  const copy = layer('Label', label.id, 0.5)
  const orphan = layer('Orphan', 'gone', 0.3)
  instance.instanceOverrides = deserializeInstanceOverrideState({
    self: [],
    descendants: [copy, orphan].map(({ id }) => [id, [['opacity', { defined: true, value: true }]]])
  })

  migrateInstanceLayers(graph)

  expect(getLayerOverride(graph, copy, 'opacity')).toBe(0.5)
  expect([orphan.opacity, orphan.componentId]).toEqual([0.3, null])
  expect(isLegacyInstanceLayer(graph, instance)).toBe(false)
})
