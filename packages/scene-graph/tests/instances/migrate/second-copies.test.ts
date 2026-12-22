import { expect, test } from 'bun:test'

import { SceneGraph } from '@open-pencil/scene-graph'
import { migrateInstanceLayers, setLayerOverride } from '@open-pencil/scene-graph/instances'

// Copies made twice, as graphs saved before copies were named by their paths can hold them, each
// linked to the same layer: the migration keeps the copy named by the layer and removes the rest.

test('a second copy of one layer goes when the graph is migrated, and the first keeps its override', () => {
  const graph = new SceneGraph()
  const page = graph.getPages()[0].id
  const brand = graph.createNode('COMPONENT', page, { name: 'Brand' })
  const icon = graph.createNode('RECTANGLE', brand.id, { name: 'Brand icon' })
  const name = graph.createNode('TEXT', brand.id, { name: 'Brand name', text: 'Brand' })
  const instance = graph.createInstance(brand.id, page)
  if (!instance) throw new Error('no instance')
  const [iconCopy, nameCopy] = instance.childIds
  graph.updateNode(nameCopy, { text: 'Acme' })
  setLayerOverride(graph, graph.getChildren(instance.id)[1], 'text', 'Acme')
  graph.createNode('RECTANGLE', instance.id, { name: 'Brand icon', componentId: icon.id })
  graph.createNode('TEXT', instance.id, { name: 'Brand name', componentId: name.id })

  migrateInstanceLayers(graph)
  graph.syncInstance(instance.id)

  expect(instance.childIds).toEqual([iconCopy, nameCopy])
  expect(graph.getNode(nameCopy)?.text).toBe('Acme')
})

test('a second copy of one layer under another frame of the instance goes', () => {
  const graph = new SceneGraph()
  const page = graph.getPages()[0].id
  const card = graph.createNode('COMPONENT', page, { name: 'Card' })
  const header = graph.createNode('FRAME', card.id, { name: 'Header' })
  const title = graph.createNode('TEXT', header.id, { name: 'Title', text: 'Title' })
  graph.createNode('FRAME', card.id, { name: 'Body' })
  const instance = graph.createInstance(card.id, page)
  if (!instance) throw new Error('no instance')
  const [headerCopy, bodyCopy] = instance.childIds
  const [titleCopy] = graph.getNode(headerCopy)?.childIds ?? []
  graph.createNode('TEXT', bodyCopy, { name: 'Title', text: 'Title', componentId: title.id })

  migrateInstanceLayers(graph)

  expect(graph.getNode(headerCopy)?.childIds).toEqual([titleCopy])
  expect(graph.getNode(bodyCopy)?.childIds).toEqual([])
})

test('a second copy of one layer inside a nested instance goes', () => {
  const graph = new SceneGraph()
  const page = graph.getPages()[0].id
  const brand = graph.createNode('COMPONENT', page, { name: 'Brand' })
  graph.createNode('RECTANGLE', brand.id, { name: 'Brand icon' })
  const card = graph.createNode('COMPONENT', page, { name: 'Card' })
  const source = graph.createInstance(brand.id, card.id)
  const instance = graph.createInstance(card.id, page)
  if (!source || !instance) throw new Error('no instance')
  const [nested] = instance.childIds
  const [iconCopy] = graph.getNode(nested)?.childIds ?? []
  graph.createNode('RECTANGLE', nested, { name: 'Brand icon', componentId: source.childIds[0] })

  migrateInstanceLayers(graph)

  expect(graph.getNode(nested)?.childIds).toEqual([iconCopy])
})

test('a second copy of one layer is not taken for another layer of the same name', () => {
  const graph = new SceneGraph()
  const page = graph.getPages()[0].id
  const icons = graph.createNode('COMPONENT', page, { name: 'Icons' })
  const first = graph.createNode('RECTANGLE', icons.id, { name: 'Icon' })
  const instance = graph.createInstance(icons.id, page)
  if (!instance) throw new Error('no instance')
  const [firstCopy] = instance.childIds
  const second = graph.createNode('RECTANGLE', instance.id, { name: 'Icon', componentId: first.id })
  graph.updateNode(second.id, { opacity: 0.5 })
  graph.createNode('RECTANGLE', icons.id, { name: 'Icon' })

  migrateInstanceLayers(graph)
  graph.syncInstance(instance.id)

  const [, placed] = instance.childIds
  expect(instance.childIds[0]).toBe(firstCopy)
  expect(placed).not.toBe(second.id)
  expect(graph.getNode(placed)?.opacity).toBe(1)
})
