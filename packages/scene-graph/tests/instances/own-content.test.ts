import { expect, test } from 'bun:test'

import { type SceneNode, SceneGraph } from '@open-pencil/scene-graph'
import { recordInstanceOverride, recordOwnContent } from '@open-pencil/scene-graph/instances'
import { expectDefined } from '@open-pencil/test-support/assert'

/** A set whose Fancy variant shows another text and visibility than the set's defaults. */
function openedSet() {
  const graph = new SceneGraph()
  const page = graph.getPages()[0].id
  const set = graph.createNode('COMPONENT_SET', page, {
    name: 'Badge',
    componentPropertyDefinitions: [
      { id: 'label', name: 'Label', type: 'TEXT', defaultValue: 'Plain' },
      { id: 'dot', name: 'Dot', type: 'BOOLEAN', defaultValue: 'false' }
    ]
  })
  const variant = (name: string, text: string, visible: boolean) => {
    const main = graph.createNode('COMPONENT', set.id, { name })
    const label = graph.createNode('TEXT', main.id, {
      name: 'Label',
      text,
      componentPropertyReferences: [{ propertyId: 'label', field: 'TEXT' }]
    })
    const dot = graph.createNode('RECTANGLE', main.id, {
      name: 'Dot',
      visible,
      componentPropertyReferences: [{ propertyId: 'dot', field: 'VISIBLE' }]
    })
    return { main, label, dot }
  }
  const plain = variant('Kind=Plain', 'Plain', false)
  const fancy = variant('Kind=Fancy', 'Fancy', true)
  recordOwnContent(graph, [...graph.getAllNodes()])
  const use = (component: SceneNode, parentId = page) =>
    expectDefined(graph.createInstance(component.id, parentId), 'instance')
  return { graph, page, plain, fancy, use }
}

function look(graph: SceneGraph, holder: SceneNode) {
  const [label, dot] = graph.getChildren(holder.id)
  return [label.text, dot.visible]
}

test('an instance without values shows the defaults over its main’s own content through syncs', () => {
  const { graph, fancy, use } = openedSet()
  const instance = use(fancy.main)
  expect(look(graph, instance)).toEqual(['Plain', false])
  graph.updateNode(fancy.label.id, { opacity: 0.5 })
  graph.updateNode(fancy.dot.id, { opacity: 0.5 })
  graph.syncInstances(fancy.main.id)
  expect(look(graph, instance)).toEqual(['Plain', false])
  expect(graph.getChildren(instance.id).map(({ opacity }) => opacity)).toEqual([0.5, 0.5])
  expect(look(graph, fancy.main)).toEqual(['Fancy', true])
})

test('a new instance does not draw the default with the letters of its main’s text', () => {
  const { graph, fancy, use } = openedSet()
  const letter = { x: 0, y: 0, fontSize: 12, commandsBlob: new Uint8Array() }
  graph.updateNode(fancy.label.id, { derivedTextGlyphs: [letter] })
  const [label] = graph.getChildren(use(fancy.main).id)
  expect([label.text, label.derivedTextGlyphs]).toEqual(['Plain', null])
})

test('an instance’s values and edits win over the default', () => {
  const { graph, fancy, use } = openedSet()
  const assigned = use(fancy.main)
  graph.updateNode(assigned.id, { componentPropertyAssignments: { label: 'Mine', dot: 'true' } })
  const edited = use(fancy.main)
  const [label] = graph.getChildren(edited.id)
  graph.updateNode(label.id, { text: 'Typed' })
  recordInstanceOverride(graph, label.id, ['text'])
  graph.syncInstances(fancy.main.id)
  expect(look(graph, assigned)).toEqual(['Mine', true])
  expect(look(graph, edited)).toEqual(['Typed', false])
})

test('switching variants there and back leaves an instance without values as it was', () => {
  const { graph, plain, fancy, use } = openedSet()
  const instance = use(plain.main)
  graph.swapInstanceComponent(instance.id, fancy.main.id)
  expect(look(graph, instance)).toEqual(['Plain', false])
  graph.swapInstanceComponent(instance.id, plain.main.id)
  expect(look(graph, instance)).toEqual(['Plain', false])
})

test('an instance nested in another component shows the default there and in its copies', () => {
  const { graph, page, fancy, use } = openedSet()
  const card = graph.createNode('COMPONENT', page, { name: 'Card' })
  const nested = use(fancy.main, card.id)
  const placed = use(card)
  const copy = graph.getChildren(placed.id)[0]
  graph.syncInstances(fancy.main.id)
  graph.syncInstances(card.id)
  expect([look(graph, nested), look(graph, copy)]).toEqual([
    ['Plain', false],
    ['Plain', false]
  ])
  const [label] = graph.getChildren(nested.id)
  graph.updateNode(label.id, { text: 'Fancy' })
  recordInstanceOverride(graph, label.id, ['text'])
  graph.syncInstances(card.id)
  expect(look(graph, copy)).toEqual(['Fancy', false])
})

test('an instance follows a main whose content is changed, and the default again once it is put back', () => {
  const { graph, fancy, use } = openedSet()
  const instance = use(fancy.main)
  graph.updateNode(fancy.label.id, { text: 'Changed' })
  graph.syncInstances(fancy.main.id)
  expect(look(graph, instance)).toEqual(['Changed', false])
  graph.updateNode(fancy.label.id, { text: 'Fancy' })
  graph.syncInstances(fancy.main.id)
  expect(look(graph, instance)).toEqual(['Plain', false])
})

test('an instance of a duplicated main shows the defaults until the duplicate is changed', () => {
  const { graph, fancy, use } = openedSet()
  const duplicate = expectDefined(
    graph.cloneTree(fancy.main.id, expectDefined(fancy.main.parentId, 'set')),
    'duplicate'
  )
  const instances = [use(duplicate), use(fancy.main)]
  const shown = () => instances.map((instance) => look(graph, instance))
  expect(look(graph, duplicate)).toEqual(['Fancy', true])
  expect(shown()).toEqual([
    ['Plain', false],
    ['Plain', false]
  ])
  graph.updateNode(graph.getChildren(duplicate.id)[0].id, { text: 'Changed' })
  graph.syncInstances(duplicate.id)
  expect(shown()).toEqual([
    ['Changed', false],
    ['Plain', false]
  ])
})

test('a layer duplicated inside its main shows the default in instances too', () => {
  const { graph, fancy, use } = openedSet()
  graph.cloneTree(fancy.label.id, fancy.main.id)
  const instance = use(fancy.main)
  expect(graph.getChildren(instance.id).map(({ text }) => text)).toEqual(['Plain', '', 'Plain'])
})

test('instances show what a layer moved to another variant holds', () => {
  const { graph, plain, fancy, use } = openedSet()
  graph.deleteNode(plain.label.id)
  graph.reparentNode(fancy.label.id, plain.main.id)
  const instance = use(plain.main)
  expect(graph.getChildren(instance.id).map(({ text }) => text)).toEqual(['', 'Fancy'])
  graph.syncInstances(plain.main.id)
  expect(graph.getChildren(instance.id).map(({ text }) => text)).toEqual(['', 'Fancy'])
})

test('a layer moved to another variant and back keeps the default in instances', () => {
  const { graph, plain, fancy, use } = openedSet()
  const instance = use(fancy.main)
  graph.reparentNode(fancy.label.id, plain.main.id)
  graph.syncInstances(fancy.main.id)
  graph.insertChildAt(fancy.label.id, fancy.main.id, 0)
  graph.syncInstances(fancy.main.id)
  expect(look(graph, instance)).toEqual(['Plain', false])
})

const BOUND_CONTENT = [
  { field: 'text', type: 'STRING', main: 'Fancy', own: 'Bound', at: 0 },
  { field: 'visible', type: 'BOOLEAN', main: true, own: true, at: 1 }
] as const

function contentVariable(graph: SceneGraph, type: 'STRING' | 'BOOLEAN', value: string | boolean) {
  const collection = graph.createCollection('Content')
  return graph.createVariable('Shown', type, collection.id, value).id
}

test.each(BOUND_CONTENT)(
  'instances show the variable a main’s $field is bound to, and the default once it is unbound',
  ({ field, type, main, at }) => {
    const { graph, fancy, use } = openedSet()
    const layer = graph.getChildren(fancy.main.id)[at]
    const instance = use(fancy.main)
    graph.bindVariable(layer.id, field, contentVariable(graph, type, main))
    graph.syncInstances(fancy.main.id)
    const shown = [instance, use(fancy.main)].map((holder) => look(graph, holder)[at])
    expect(shown).toEqual([main, main])
    graph.unbindVariable(layer.id, field)
    graph.syncInstances(fancy.main.id)
    expect(look(graph, instance)).toEqual(['Plain', false])
  }
)

test.each(BOUND_CONTENT)(
  'an instance shows the variable its own $field is bound to over the default',
  ({ field, type, own, at }) => {
    const { graph, fancy, use } = openedSet()
    const instance = use(fancy.main)
    const copy = graph.getChildren(instance.id)[at]
    graph.bindVariable(copy.id, field, contentVariable(graph, type, own))
    graph.updateNode(copy.id, { [field]: own })
    graph.updateNode(graph.getChildren(fancy.main.id)[at].id, { opacity: 0.5 })
    graph.syncInstances(fancy.main.id)
    const synced = look(graph, instance)[at]
    graph.deleteNode(copy.id)
    graph.syncInstances(fancy.main.id)
    const made = look(graph, instance)[at]
    expect([synced, made]).toEqual([own, own])
  }
)
