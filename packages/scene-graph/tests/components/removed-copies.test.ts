import { expect, test } from 'bun:test'

import { SceneGraph } from '@open-pencil/scene-graph'
import { hasLayerOverride, setLayerOverride } from '@open-pencil/scene-graph/instances'
import { DEFAULT_HISTORY_LIMIT } from '@open-pencil/scene-graph/undo'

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
