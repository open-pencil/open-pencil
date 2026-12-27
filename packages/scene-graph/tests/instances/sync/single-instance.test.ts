import { expect, test } from 'bun:test'

import { SceneGraph } from '@open-pencil/scene-graph'
import { instanceLayerId } from '@open-pencil/scene-graph/instances'

function must<T>(value: T | null | undefined, what: string): T {
  if (value === null || value === undefined) throw new Error(`Missing ${what}`)
  return value
}

/** A Button with a label, drawn in a Card, and a Card placed on the page. */
function buttonInCard() {
  const graph = new SceneGraph()
  const page = graph.getPages()[0].id
  const button = graph.createNode('COMPONENT', page, { name: 'Button', width: 80, height: 20 })
  const label = graph.createNode('TEXT', button.id, { name: 'Label', text: 'Buy' })
  const card = graph.createNode('COMPONENT', page, { name: 'Card', width: 200, height: 40 })
  const cardButton = must(graph.createInstance(button.id, card.id), 'button in card')
  const placed = must(graph.createInstance(card.id, page), 'placed card')
  const copy = must(graph.getNode(instanceLayerId(placed.id, [cardButton.id])), 'button copy')
  const copyLabel = () =>
    must(graph.getNode(instanceLayerId(placed.id, [cardButton.id, label.id])), 'label copy')
  return { graph, label, cardButton, copy, copyLabel }
}

test('syncing one copy of a nested instance brings it up to date with its main component', () => {
  const { graph, label, cardButton, copy, copyLabel } = buttonInCard()
  graph.updateNode(label.id, { text: 'Order' })

  graph.syncInstance(copy.id)

  expect(copyLabel().text).toBe('Order')
  // The layer the copy copies takes the component's change on the way.
  expect(graph.getChildren(cardButton.id)[0]?.text).toBe('Order')
})
