import { expect, test } from 'bun:test'

import { SceneGraph } from '@open-pencil/scene-graph'
import {
  deleteLayerOverride,
  hasLayerOverride,
  instanceLayerId,
  recordInstanceOverride,
  setLayerOverride
} from '@open-pencil/scene-graph/instances'
import { hasInstanceOverride } from '@open-pencil/scene-graph/instances/overrides'

import { observeWrites } from '../helpers/observe'

test('recordInstanceOverride reports the instance before its overrides change', () => {
  const graph = new SceneGraph()
  const page = graph.getPages()[0]
  const component = graph.createNode('COMPONENT', page.id)
  const layer = graph.createNode('RECTANGLE', component.id)
  const instance = graph.createInstance(component.id, page.id)
  if (!instance) throw new Error('No instance')
  const copy = graph.getChildren(instance.id)[0]

  const seen = observeWrites(graph)
  recordInstanceOverride(graph, copy.id, ['opacity'])
  seen.stop()

  const kept = seen.before.get(instance.id)
  expect(kept && hasInstanceOverride(kept.overrides, [layer.id], 'opacity')).toBe(false)
  expect(hasLayerOverride(graph, copy, 'opacity')).toBe(true)
  expect(seen.touched.has(instance.id)).toBe(true)
})

test('setLayerOverride and deleteLayerOverride report the instance before writing its overrides', () => {
  const graph = new SceneGraph()
  const page = graph.getPages()[0]
  const component = graph.createNode('COMPONENT', page.id)
  const layer = graph.createNode('RECTANGLE', component.id)
  const instance = graph.createInstance(component.id, page.id)
  if (!instance) throw new Error('No instance')
  const copy = graph.getChildren(instance.id)[0]

  const setting = observeWrites(graph)
  setLayerOverride(graph, copy, 'opacity', 0.5)
  setting.stop()
  const beforeSet = setting.before.get(instance.id)
  expect(beforeSet && hasInstanceOverride(beforeSet.overrides, [layer.id], 'opacity')).toBe(false)

  const deleting = observeWrites(graph)
  deleteLayerOverride(graph, copy, 'opacity')
  deleting.stop()
  const beforeDelete = deleting.before.get(instance.id)
  expect(beforeDelete && hasInstanceOverride(beforeDelete.overrides, [layer.id], 'opacity')).toBe(
    true
  )
  expect(hasLayerOverride(graph, copy, 'opacity')).toBe(false)
})

test('a sync that removes or restores a copy publishes its owner’s overrides when they change', () => {
  const graph = new SceneGraph()
  const page = graph.getPages()[0]
  const component = graph.createNode('COMPONENT', page.id)
  const layer = graph.createNode('RECTANGLE', component.id)
  const plain = graph.createNode('RECTANGLE', component.id)
  const instance = graph.createInstance(component.id, page.id)
  if (!instance) throw new Error('No instance')
  recordInstanceOverride(graph, graph.getChildren(instance.id)[0].id, ['opacity'])
  const published: string[] = []
  graph.onNodeEvents({
    updated: (id, changes) => {
      if (id === instance.id && 'instanceOverrides' in changes) published.push(id)
    }
  })
  const moveAndSync = (id: string, parentId: string) => {
    graph.reparentNode(id, parentId)
    graph.syncInstances(component.id)
  }

  moveAndSync(plain.id, page.id)
  moveAndSync(plain.id, component.id)
  expect(published).toHaveLength(0)

  moveAndSync(layer.id, page.id)
  const overrides = () => graph.getNode(instance.id)?.instanceOverrides
  expect(
    hasInstanceOverride(overrides() ?? instance.instanceOverrides, [layer.id], 'opacity')
  ).toBe(false)
  expect(published).toHaveLength(1)
  moveAndSync(layer.id, component.id)
  const copy = graph.getNode(instanceLayerId(instance.id, [layer.id]))
  expect(copy && hasLayerOverride(graph, copy, 'opacity')).toBe(true)
  expect(published).toHaveLength(2)
})
