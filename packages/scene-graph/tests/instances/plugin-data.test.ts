import { expect, test } from 'bun:test'

import { SceneGraph, type SceneNode } from '@open-pencil/scene-graph'
import { setLayerOverride } from '@open-pencil/scene-graph/instances'
import { pluginDataOverrideField } from '@open-pencil/scene-graph/instances/overrides'
import { withPluginData, OPEN_PENCIL_PLUGIN_DATA } from '@open-pencil/scene-graph/plugin-data'
import { expectDefined } from '@open-pencil/test-support/assert'

const entry = (key: string, value: string) => ({ pluginId: 'demo', key, value })
const claim = (key: string) => pluginDataOverrideField({ pluginId: 'demo', key })

const values = (node: SceneNode) =>
  Object.fromEntries(node.pluginData.map(({ key, value }) => [key, value]))

function component(graph: SceneGraph, name: string, pluginData = [entry('a', name)]) {
  const main = graph.createNode('COMPONENT', graph.getPages()[0].id, { name })
  return { main, layer: graph.createNode('FRAME', main.id, { name: 'Box', pluginData }) }
}

function placed(graph: SceneGraph, main: SceneNode) {
  const instance = expectDefined(graph.createInstance(main.id, graph.getPages()[0].id))
  return { instance, copy: () => graph.getChildren(instance.id)[0] }
}

test('a copy keeps the entries its instance claims and follows its component for the rest', () => {
  const graph = new SceneGraph()
  const { main, layer } = component(graph, 'Card', [entry('a', '1'), entry('b', '1')])
  const { copy } = placed(graph, main)
  setLayerOverride(graph, copy(), claim('a'), 'own')
  graph.updateNode(layer.id, { pluginData: [entry('a', '2'), entry('b', '2'), entry('c', '2')] })
  graph.syncInstances(main.id)
  expect(values(copy())).toEqual({ a: 'own', b: '2', c: '2' })

  setLayerOverride(graph, copy(), claim('b'), null)
  graph.updateNode(layer.id, { pluginData: [entry('a', '3'), entry('b', '3')] })
  graph.syncInstances(main.id)
  expect(values(copy())).toEqual({ a: 'own' })
})

test('syncing plugin data leaves OpenPencil’s own entries to the fields they belong to', () => {
  const graph = new SceneGraph()
  const { main, layer } = component(graph, 'Card')
  const { copy } = placed(graph, main)
  const ignores = withPluginData(copy().pluginData, OPEN_PENCIL_PLUGIN_DATA.lintIgnores, [
    'contrast'
  ])
  graph.updateNode(copy().id, { pluginData: ignores })
  graph.updateNode(layer.id, { pluginData: [entry('a', '2')] })
  graph.syncInstances(main.id)
  expect(values(copy())).toEqual({ a: '2', lintIgnores: '["contrast"]' })
})

test('a claimed entry stays when the instance around it is swapped', () => {
  const graph = new SceneGraph()
  const first = component(graph, 'First')
  const second = component(graph, 'Second')
  const { instance, copy } = placed(graph, first.main)
  graph.updateNode(copy().id, { pluginData: [entry('a', 'First'), entry('own', '1')] })
  setLayerOverride(graph, copy(), claim('own'), '1')
  graph.swapInstanceComponent(instance.id, second.main.id)
  expect(values(copy())).toEqual({ a: 'Second', own: '1' })
})

test('a swapped nested instance shows a claim that arrives without its plugin data', () => {
  const graph = new SceneGraph()
  const [first, second] = [component(graph, 'First'), component(graph, 'Second')]
  const card = graph.createNode('COMPONENT', graph.getPages()[0].id, { name: 'Card' })
  graph.createInstance(first.main.id, card.id, { pluginData: [entry('a', '1')] })
  const { copy } = placed(graph, card)
  graph.swapInstanceComponent(copy().id, second.main.id)
  setLayerOverride(graph, copy(), claim('own'), '2')
  graph.syncInstances(card.id)
  expect(values(copy())).toEqual({ a: '1', own: '2' })
})

test('a copy follows a change in which of two entries with one key comes first', () => {
  const graph = new SceneGraph()
  const { main, layer } = component(graph, 'Card', [entry('a', '1'), entry('a', '2')])
  const { copy } = placed(graph, main)
  const pluginData = [entry('a', '2'), entry('a', '1')]
  graph.updateNode(layer.id, { pluginData })
  graph.syncInstances(main.id)
  expect(copy().pluginData).toEqual(pluginData)
})
