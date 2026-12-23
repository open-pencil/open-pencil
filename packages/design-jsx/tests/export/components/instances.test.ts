import { expect, test } from 'bun:test'

import { sceneNodeToJSX } from '#design-jsx/index'

import { setLayerOverride } from '@open-pencil/scene-graph/instances'
import { missingComponentSwap } from '@open-pencil/scene-graph/instances/overrides'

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
