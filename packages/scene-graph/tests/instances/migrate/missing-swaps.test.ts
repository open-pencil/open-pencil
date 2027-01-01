import { expect, test } from 'bun:test'

import { SceneGraph } from '@open-pencil/scene-graph'
import {
  getLayerOverride,
  migrateInstanceLayers,
  setLayerOverride
} from '@open-pencil/scene-graph/instances'
import { missingComponentSwap } from '@open-pencil/scene-graph/instances/overrides'
import { expectDefined } from '@open-pencil/test-support/assert'

test('a migration beside a copy swapped to a missing component leaves the swap in place', () => {
  const graph = new SceneGraph()
  const page = graph.getPages()[0].id
  const star = graph.createNode('COMPONENT', page, { name: 'Star' })
  const dot = graph.createNode('RECTANGLE', star.id, { name: 'Dot' })
  const badge = graph.createNode('COMPONENT', page, { name: 'Badge' })
  graph.createInstance(star.id, badge.id, { name: 'Icon' })
  const placed = expectDefined(graph.createInstance(badge.id, page))
  const icon = expectDefined(graph.getChildren(placed.id)[0])
  const swap = missingComponentSwap({ sessionID: 99, localID: 77 })
  setLayerOverride(graph, icon, 'componentId', swap)
  graph.syncInstances(badge.id)
  const legacy = expectDefined(graph.createInstance(star.id, page))
  graph.createNode('RECTANGLE', legacy.id, { name: 'Dot', componentId: dot.id })

  migrateInstanceLayers(graph)

  expect(legacy.childIds).toHaveLength(1)
  expect(graph.getNode(icon.id)?.componentId).toBeNull()
  expect(getLayerOverride(graph, icon, 'componentId')).toEqual(swap)
})
