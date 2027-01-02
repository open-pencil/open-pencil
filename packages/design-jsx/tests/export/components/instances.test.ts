import { expect, test } from 'bun:test'

import { sceneNodeToJSX } from '#design-jsx/index'

import { setLayerOverride } from '@open-pencil/scene-graph/instances'
import {
  missingComponentSwap,
  pluginDataOverrideField
} from '@open-pencil/scene-graph/instances/overrides'
import { expectDefined } from '@open-pencil/test-support/assert'

import { makeGraph, pageId } from '../helpers'

test('leaves out a swap between two components the document lacks', () => {
  const graph = makeGraph()
  const badge = graph.createNode('COMPONENT', pageId(graph), { name: 'Badge' })
  graph.createNode('INSTANCE', badge.id, { name: 'Icon' })
  const placed = graph.createInstance(badge.id, pageId(graph), { name: 'Placed badge' })
  if (!placed) {
    throw new Error('No instance')
  }
  const [icon] = graph.getChildren(placed.id)
  setLayerOverride(graph, icon, 'componentId', missingComponentSwap({ sessionID: 99, localID: 77 }))
  expect(sceneNodeToJSX(placed.id, graph)).toBe('<Instance name="Placed badge" of="Badge" />')
})

test('leaves out plugin data an instance sets on its layers', () => {
  const graph = makeGraph()
  const page = pageId(graph)
  const icon = graph.createNode('COMPONENT', page, { name: 'Icon' })
  const card = graph.createNode('COMPONENT', page, { name: 'Card' })
  graph.createNode('TEXT', card.id, { name: 'Title', text: 'Hi' })
  graph.createInstance(icon.id, card.id)
  const placed = expectDefined(graph.createInstance(card.id, page, { name: 'Placed card' }))
  for (const layer of graph.getChildren(placed.id))
    setLayerOverride(graph, layer, pluginDataOverrideField({ pluginId: 'demo', key: 'a' }), '1')
  expect(sceneNodeToJSX(placed.id, graph)).toBe('<Instance name="Placed card" of="Card" />')
})
