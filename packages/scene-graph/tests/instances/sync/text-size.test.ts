import { expect, test } from 'bun:test'

import { SceneGraph } from '@open-pencil/scene-graph'
import { expectDefined } from '@open-pencil/test-support/assert'

function savedLabelInLargeMode() {
  const graph = new SceneGraph()
  const pageId = graph.getPages()[0].id
  const sizes = graph.createCollection('Type')
  const large = expectDefined(graph.createMode(sizes.id, 'Large'), 'mode')
  const fontSize = graph.createVariable('Label', 'FLOAT', sizes.id, 12)
  fontSize.valuesByMode[large] = 32
  const card = graph.createNode('COMPONENT', pageId, { name: 'Card', width: 300, height: 60 })
  const label = graph.createNode('TEXT', card.id, {
    name: 'Label',
    text: 'Hello',
    fontSize: 12,
    width: 29,
    height: 15,
    textAutoResize: 'WIDTH_AND_HEIGHT'
  })
  graph.bindVariable(label.id, 'fontSize', fontSize.id)
  const area = graph.createNode('FRAME', pageId, { variableModes: { [sizes.id]: large } })
  const placed = expectDefined(graph.createInstance(card.id, area.id), 'placed card')
  const copy = expectDefined(graph.getChildren(placed.id)[0], 'copy')
  const saved = { width: 71, height: 39 }
  graph.updateNode(copy.id, { fontSize: 32, ...saved, derivedLayout: saved })
  return { graph, card, label, copy, saved }
}

test('a component edit keeps the size of a text its variable sizes in another mode', () => {
  const { graph, card, copy, saved } = savedLabelInLargeMode()

  graph.updateNode(card.id, { opacity: 0.5 })
  graph.syncInstances(card.id)

  expect(copy).toMatchObject({ fontSize: 32, ...saved, derivedLayout: saved })
})

test.each([
  { name: 'words', change: { text: 'Hello there' } },
  { name: 'font', change: { fontFamily: 'Roboto' } },
  { name: 'letter spacing', change: { letterSpacing: { value: 2, unit: 'PIXELS' as const } } }
])('a text edited in its component gives up its saved size for new $name', ({ change }) => {
  const { graph, card, label, copy } = savedLabelInLargeMode()

  graph.updateNode(label.id, change)
  graph.syncInstances(card.id)

  expect(copy).toMatchObject({ ...change, fontSize: 32, derivedLayout: null })
})
