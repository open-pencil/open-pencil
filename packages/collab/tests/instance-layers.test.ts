import { expect, test } from 'bun:test'

import { migrateRoomInstanceLayers } from '#collab/instance-layers'

import { SceneGraph } from '@open-pencil/scene-graph'
import { isInstanceLayerId } from '@open-pencil/scene-graph/instances'

test('converting a room’s earlier layers is no part of an edit open here', () => {
  const graph = new SceneGraph()
  const page = graph.getPages()[0].id
  const component = graph.createNode('COMPONENT', page, { name: 'Card' })
  const header = graph.createNode('FRAME', component.id, { name: 'Header' })
  const instance = graph.createNode('INSTANCE', page, { componentId: component.id })
  // A copy under an id of its own that links to its layer, as rooms shared them before.
  const copy = graph.createNode('FRAME', instance.id, { name: 'Header', componentId: header.id })
  const recorded: string[] = []
  let paused = false
  const stop = graph.observeNodeChanges({
    before: (node) => {
      if (!paused) recorded.push(node.id)
    },
    created: (node) => {
      if (!paused) recorded.push(node.id)
    },
    pause: () => {
      paused = true
    },
    resume: () => {
      paused = false
    }
  })

  migrateRoomInstanceLayers(graph)
  stop()

  expect(isInstanceLayerId(copy.id)).toBe(true)
  expect(recorded).toEqual([])
})
