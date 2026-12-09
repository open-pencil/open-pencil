import { expect, test } from 'bun:test'

import { SceneGraph } from '@open-pencil/scene-graph'
import {
  hasLayerOverride,
  instanceLayerId,
  recordInstanceOverride,
  migrateInstanceLayers,
  setLayerOverride
} from '@open-pencil/scene-graph/instances'
import { DEFAULT_HISTORY_LIMIT } from '@open-pencil/scene-graph/undo'
import { expectDefined } from '@open-pencil/test-support/assert'

/**
 * A List component whose layer A an instance overrides, deleted, then `edits` other edits that
 * each remove copies of `componentsPerEdit` components, then A coming back, as undo brings it
 * back, with the same id. Returns what the copy, named by its layer either way, shows and keeps.
 */
function restoreAfter(edits: number, componentsPerEdit = 1) {
  const graph = new SceneGraph()
  const page = graph.getPages()[0].id
  const list = graph.createNode('COMPONENT', page, { name: 'List' })
  const a = graph.createNode('TEXT', list.id, { name: 'A', text: 'a' })
  const instance = graph.createInstance(list.id, page)
  if (!instance) throw new Error('no instance')
  const [copyId] = instance.childIds
  graph.updateNode(copyId, { text: 'override' })
  setLayerOverride(graph, graph.getChildren(instance.id)[0], 'text', 'override')

  graph.deleteNode(a.id)
  graph.syncInstances(list.id)
  expect(instance.childIds).toEqual([])

  const others = Array.from({ length: componentsPerEdit }, () => {
    const other = graph.createNode('COMPONENT', page, { name: 'Other' })
    graph.createInstance(other.id, page)
    return other.id
  })
  for (let i = 0; i < edits; i++) {
    const layers = others.map((id) => graph.createNode('RECTANGLE', id))
    graph.syncInstancesTogether(others)
    for (const layer of layers) graph.deleteNode(layer.id)
    graph.syncInstancesTogether(others)
  }

  graph.createNodeWithId(a.id, 'TEXT', list.id, { name: 'A', text: 'a' })
  graph.syncInstances(list.id)
  const copy = graph.getChildren(instance.id)[0]
  expect(copy.id).toBe(copyId)
  return { text: copy.text, overridden: hasLayerOverride(graph, copy, 'text') }
}

test('a removed copy comes back with its id and overrides while undo can still reach it', () => {
  expect(restoreAfter(DEFAULT_HISTORY_LIMIT - 1)).toEqual({ text: 'override', overridden: true })
})

test('one edit that syncs several components takes one place in what undo can bring back', () => {
  expect(restoreAfter(DEFAULT_HISTORY_LIMIT - 1, 3)).toEqual({ text: 'override', overridden: true })
})

test('a removed copy older than the undo history is forgotten, so the layer comes back fresh', () => {
  expect(restoreAfter(DEFAULT_HISTORY_LIMIT)).toEqual({ text: 'a', overridden: false })
})

test('a removed copy inside a nested instance an outer switch renamed comes back with it', () => {
  const graph = new SceneGraph()
  const page = graph.getPages()[0].id
  const badge = graph.createNode('COMPONENT', page, { name: 'Badge' })
  graph.createNode('RECTANGLE', badge.id, { name: 'Icon' })
  const extra = graph.createNode('RECTANGLE', badge.id, { name: 'Extra' })
  const chips = graph.createNode('COMPONENT_SET', page, { name: 'Chip' })
  const variant = (name: string) => {
    const component = graph.createNode('COMPONENT', chips.id, { name })
    graph.createInstance(badge.id, component.id, { name: 'Badge' })
    return component
  }
  const a = variant('State=A')
  const b = variant('State=B')
  const chip = graph.createInstance(a.id, page)
  if (!chip) throw new Error('no chip')
  const nested = () => graph.getChildren(chip.id)[0]
  const extraCopy = () => graph.getChildren(nested().id).find((node) => node.name === 'Extra')
  const copy = extraCopy()
  if (!copy) throw new Error('no copy')
  graph.updateNode(copy.id, { opacity: 0.3 })
  setLayerOverride(graph, copy, 'opacity', 0.3)

  graph.deleteNode(extra.id)
  graph.syncInstances(badge.id)
  expect(extraCopy()).toBeUndefined()
  const before = nested().id
  graph.swapInstanceComponent(chip.id, b.id)
  expect(nested().id).not.toBe(before)
  graph.createNodeWithId(extra.id, 'RECTANGLE', badge.id, { name: 'Extra' })
  graph.syncInstances(badge.id)

  const back = extraCopy()
  expect(back?.opacity).toBe(0.3)
  expect(back && hasLayerOverride(graph, back, 'opacity')).toBe(true)
})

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

/** A Row holding two Badge instances, and an instance of it overriding both Badges' Extra layer. */
function rowWithBadges() {
  const graph = new SceneGraph()
  const page = graph.getPages()[0].id
  const badge = graph.createNode('COMPONENT', page, { name: 'Badge' })
  const extra = graph.createNode('RECTANGLE', badge.id, { name: 'Extra' })
  const row = graph.createNode('COMPONENT', page, { name: 'Row' })
  const badges = [0, 1].map(() => expectDefined(graph.createInstance(badge.id, row.id)))
  const instance = expectDefined(graph.createInstance(row.id, page))
  const nested = graph.getChildren(instance.id)
  for (const { id } of nested) {
    const copy = expectDefined(graph.getNode(id)?.childIds[0])
    graph.updateNode(copy, { opacity: 0.3 })
    recordInstanceOverride(graph, copy, ['opacity'])
  }
  const removeExtra = () => {
    graph.deleteNode(extra.id)
    graph.syncInstances(badge.id)
  }
  const restoreExtra = () => {
    graph.createNodeWithId(extra.id, 'RECTANGLE', badge.id, { name: 'Extra' })
    graph.syncInstances(badge.id)
  }
  return { graph, page, badge, row, badges, instance, nested, removeExtra, restoreExtra }
}

test('copies renamed in a chain are all forgotten once undo can no longer reach them', () => {
  const { graph, page, badge, row, badges, instance, nested, removeExtra, restoreExtra } =
    rowWithBadges()
  removeExtra()
  // A Badge the Row gains before its instances sync, whose id the second copy takes.
  const third = expectDefined(graph.createInstance(badge.id, row.id))
  const [firstId, secondId] = nested.map((node) => node.id)
  expect(secondId).toBe(instanceLayerId(instance.id, [badges[1].id]))
  graph.renameNodes(
    new Map([
      [firstId, secondId],
      [secondId, instanceLayerId(instance.id, [third.id])]
    ])
  )
  const other = graph.createNode('COMPONENT', page, { name: 'Other' })
  graph.createInstance(other.id, page)
  for (let i = 0; i < DEFAULT_HISTORY_LIMIT; i++) {
    const layer = graph.createNode('RECTANGLE', other.id)
    graph.syncInstances(other.id)
    graph.deleteNode(layer.id)
    graph.syncInstances(other.id)
  }

  restoreExtra()

  expect(nested.map((node) => graph.getChildren(node.id)[0].opacity)).toEqual([1, 1])
})

test('a removed copy comes back inside a nested instance detaching its owner set free', () => {
  const { graph, instance, nested, removeExtra, restoreExtra } = rowWithBadges()
  removeExtra()
  graph.detachInstance(instance.id)

  restoreExtra()

  for (const badge of nested) {
    const [copy] = graph.getChildren(badge.id)
    expect(copy.opacity).toBe(0.3)
    expect(hasLayerOverride(graph, copy, 'opacity')).toBe(true)
  }
})
