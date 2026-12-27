import { expect, test } from 'bun:test'

import { SceneGraph } from '@open-pencil/scene-graph'
import {
  deleteLayerOverride,
  recordInstanceOverride,
  setLayerOverride
} from '@open-pencil/scene-graph/instances'
import { assignmentOverrideField } from '@open-pencil/scene-graph/instances/overrides'

test('outer sync preserves a nested edit without blocking sibling or other-field inheritance', () => {
  const graph = new SceneGraph()
  const page = graph.getPages()[0]
  const inner = graph.createNode('COMPONENT', page.id)
  graph.createNode('TEXT', inner.id, { text: 'Default', opacity: 1 })
  const outer = graph.createNode('COMPONENT', page.id)
  const nestedSource = graph.createInstance(inner.id, outer.id)
  const first = graph.createInstance(outer.id, page.id)
  const second = graph.createInstance(outer.id, page.id)
  if (!nestedSource || !first || !second) throw new Error('Missing instances')
  const firstNested = graph.getChildren(first.id)[0]
  const firstText = graph.getChildren(firstNested.id)[0]
  const secondText = graph.getChildren(graph.getChildren(second.id)[0].id)[0]
  const sourceText = graph.getChildren(nestedSource.id)[0]
  graph.updateNode(firstText.id, { text: 'Local edit' })
  recordInstanceOverride(graph, firstText.id, ['text'])
  graph.updateNode(sourceText.id, { text: 'Component edit', opacity: 0.5 })
  graph.syncInstances(outer.id)
  expect(firstText.text).toBe('Local edit')
  expect(firstText.opacity).toBe(0.5)
  expect(secondText.text).toBe('Component edit')
  expect(graph.getChildren(firstNested.id)).toHaveLength(1)

  deleteLayerOverride(graph, firstText, 'text')
  graph.syncInstances(outer.id)
  expect(firstText.text).toBe('Component edit')
})

/** A card whose badge the card's component assigns "Multiplier", and two instances of the card. */
function cardWithAssignedBadge() {
  const graph = new SceneGraph()
  const page = graph.getPages()[0]
  const badge = graph.createNode('COMPONENT', page.id, {
    componentPropertyDefinitions: [
      { id: 'badge-label', name: 'Label', type: 'TEXT', defaultValue: 'Default' }
    ]
  })
  graph.createNode('TEXT', badge.id, {
    text: 'Default',
    componentPropertyReferences: [{ propertyId: 'badge-label', field: 'TEXT' }]
  })
  const card = graph.createNode('COMPONENT', page.id)
  const sourceBadge = graph.createInstance(badge.id, card.id, {
    componentPropertyAssignments: { 'badge-label': 'Multiplier' }
  })
  const instance = graph.createInstance(card.id, page.id)
  const sibling = graph.createInstance(card.id, page.id)
  if (!sourceBadge || !instance || !sibling) throw new Error('Missing instances')
  const nested = graph.getChildren(instance.id)[0]
  const label = graph.getChildren(nested.id)[0]
  const siblingLabel = graph.getChildren(graph.getChildren(sibling.id)[0].id)[0]
  // The card instance edits the label, as a Figma file records a text override on it.
  graph.updateNode(label.id, { text: 'Bonus amount' })
  setLayerOverride(graph, label, 'text')
  return { graph, badge, card, nested, label, siblingLabel }
}

test('a text edit in the outer instance outranks the assignment its component makes', () => {
  const { graph, badge, card, label, siblingLabel } = cardWithAssignedBadge()
  graph.updateNode(graph.getChildren(badge.id)[0].id, { opacity: 0.5 })

  for (const component of [card, badge, card]) {
    graph.syncInstances(component.id)
    expect(label.text).toBe('Bonus amount')
    expect(siblingLabel.text).toBe('Multiplier')
  }
  expect(label.opacity).toBe(0.5)
  deleteLayerOverride(graph, label, 'text')
  graph.syncInstances(card.id)
  expect(label.text).toBe('Multiplier')
})

test('an assignment the same instance overrides outranks its text edit', () => {
  const { graph, card, nested, label } = cardWithAssignedBadge()
  graph.updateNode(nested.id, { componentPropertyAssignments: { 'badge-label': 'Assigned' } })
  setLayerOverride(graph, nested, assignmentOverrideField('badge-label'), 'Assigned')

  graph.syncInstances(card.id)

  expect(label.text).toBe('Assigned')
})

test('a frame wrapped around a label keeps the outer instance’s text edit of it', () => {
  const { graph, badge, card, label, siblingLabel } = cardWithAssignedBadge()
  const [badgeLabel] = graph.getChildren(badge.id)
  const frame = graph.createNode('FRAME', badge.id, { name: 'Wrapper' })
  graph.reparentNode(badgeLabel.id, frame.id)

  for (const component of [badge, card]) graph.syncInstances(component.id)

  expect(graph.getNode(label.parentId ?? '')?.name).toBe('Wrapper')
  expect(label.text).toBe('Bonus amount')
  expect(siblingLabel.text).toBe('Multiplier')
})

test('a sync shows the text an outranking edit records, as a collaborator’s record brings it', () => {
  const { graph, card, label } = cardWithAssignedBadge()
  // The record changes without the copy, as a collaborator's or an undone edit arrives.
  setLayerOverride(graph, label, 'text', 'Edited elsewhere')

  graph.syncInstances(card.id)

  expect(label.text).toBe('Edited elsewhere')
})

test('a new copy shows an assignment that outranks the text its owner records', () => {
  const graph = new SceneGraph()
  const page = graph.getPages()[0]
  const badge = graph.createNode('COMPONENT', page.id, {
    componentPropertyDefinitions: [
      { id: 'badge-label', name: 'Label', type: 'TEXT', defaultValue: 'Default' }
    ]
  })
  const text = graph.createNode('TEXT', badge.id, {
    text: 'Default',
    componentPropertyReferences: [{ propertyId: 'badge-label', field: 'TEXT' }]
  })
  // At the same level the assignment wins over the text edit.
  const instance = graph.createInstance(badge.id, page.id, {
    componentPropertyAssignments: { 'badge-label': 'Assigned' },
    instanceOverrides: {
      self: new Map(),
      layers: new Map([[text.id, new Map<string, unknown>([['text', 'Edited']])]])
    }
  })
  if (!instance) throw new Error('Missing instance')

  expect(graph.getChildren(instance.id)[0]?.text).toBe('Assigned')
})
