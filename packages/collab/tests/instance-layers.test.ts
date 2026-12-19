import { expect, test } from 'bun:test'

import { migrateRoomInstanceLayers } from '#collab/instance-layers'

import { SceneGraph, type SceneNode } from '@open-pencil/scene-graph'
import { isInstanceLayerId, isLegacyInstanceLayer } from '@open-pencil/scene-graph/instances'
import { deserializeInstanceOverrideState } from '@open-pencil/scene-graph/instances/overrides'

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

test('converting writes every layer it changes, even where the overrides read the same', () => {
  const graph = new SceneGraph()
  const page = graph.getPages()[0].id
  const component = graph.createNode('COMPONENT', page, { name: 'Card' })
  graph.createNode('FRAME', component.id, { name: 'Header' })
  // Saved by an earlier build, which kept copies' overrides apart even when there were none.
  const instance = graph.createNode('INSTANCE', page, {
    componentId: component.id,
    instanceOverrides: deserializeInstanceOverrideState({ self: [], layers: [], descendants: [] })
  })
  // A layer of the instance's that links to a component layer gone since.
  const stray = graph.createNode('FRAME', instance.id, { name: 'Stray', componentId: 'gone' })
  const written = new Map<string, Partial<SceneNode>>()
  const stop = graph.onNodeEvents({ updated: (id, changes) => written.set(id, changes) })

  migrateRoomInstanceLayers(graph)
  stop()

  expect(stray.componentId).toBeNull()
  expect(written.get(stray.id)).toMatchObject({ componentId: null })
  expect(written.has(instance.id)).toBe(true)
  expect(isLegacyInstanceLayer(graph, instance)).toBe(false)
})
