import { expect, test } from 'bun:test'

import { SceneGraph } from '@open-pencil/scene-graph'
import { flowChildren } from '@open-pencil/scene-graph/layout'

test('flow children keep layer order and skip layers outside the flow', () => {
  const graph = new SceneGraph()
  const frame = graph.createNode('FRAME', graph.getPages()[0].id, {
    layoutMode: 'HORIZONTAL'
  })
  const first = graph.createNode('RECTANGLE', frame.id)
  graph.createNode('RECTANGLE', frame.id, { visible: false })
  graph.createNode('RECTANGLE', frame.id, { layoutPositioning: 'ABSOLUTE' })
  graph.createNode('BOOLEAN_OPERATION', frame.id)
  const last = graph.createNode('TEXT', frame.id)

  expect(flowChildren(graph, frame).map((child) => child.id)).toEqual([first.id, last.id])
})
