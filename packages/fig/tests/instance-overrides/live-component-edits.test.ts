import { expect, test } from 'bun:test'

import { syncSourceLayers } from '#fig/instance-overrides/live-component-edits'

import { SceneGraph } from '@open-pencil/scene-graph'
import { instanceLayerId } from '@open-pencil/scene-graph/instances'
import { expectDefined } from '@open-pencil/test-support/assert'

test('a swapped nested copy takes its own component’s edits, not the one its layer shows', () => {
  const graph = new SceneGraph()
  const page = graph.getPages()[0].id
  const badge = graph.createNode('COMPONENT', page, { name: 'Badge' })
  const pill = graph.createNode('COMPONENT', page, { name: 'Pill' })
  const card = graph.createNode('COMPONENT', page, { name: 'Card' })
  const nested = expectDefined(graph.createInstance(badge.id, card.id, { name: 'Badge' }))
  const instance = expectDefined(graph.createInstance(card.id, page))
  const copyId = instanceLayerId(instance.id, [nested.id])
  graph.swapInstanceComponent(copyId, pill.id)
  const copy = expectDefined(graph.getNode(copyId))

  const sources = syncSourceLayers(graph, copy).map((node) => node.id)

  expect(sources.at(-1)).toBe(pill.id)
  expect(sources).not.toContain(badge.id)
})
