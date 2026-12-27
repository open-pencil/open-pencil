import { describe, expect, test } from 'bun:test'

import { SceneGraph, type SceneNode } from '@open-pencil/scene-graph'
import { instanceLayerId, instanceLayerSource } from '@open-pencil/scene-graph/instances'
import {
  assignmentOverrideField,
  hasInstanceOverride
} from '@open-pencil/scene-graph/instances/overrides'
import {
  claimSlotContent,
  ownsSlotContent,
  resetSlotContent,
  slotPropertyId,
  slotScope
} from '@open-pencil/scene-graph/slots'
import { expectDefined } from '@open-pencil/test-support/assert'

const SLOT = 'panel:content'

/**
 * A Card component holding a Panel instance whose slot the Card filled with text of its own, and
 * an instance of the Card: Figma shows that text in the instance as a copy of the Card's layer.
 */
function cardWithFilledPanel() {
  const graph = new SceneGraph()
  const page = graph.getPages()[0]
  const panel = graph.createNode('COMPONENT', page.id, {
    name: 'Panel',
    componentPropertyDefinitions: [{ id: SLOT, name: 'Content', type: 'SLOT', defaultValue: '' }]
  })
  const panelSlot = graph.createNode('FRAME', panel.id, {
    name: 'Content',
    componentPropertyReferences: [{ propertyId: SLOT, field: 'SLOT_CONTENT' }]
  })
  graph.createNode('TEXT', panelSlot.id, { name: 'Default', text: 'Default' })
  const card = graph.createNode('COMPONENT', page.id, { name: 'Card' })
  const nested = expectDefined(graph.createInstance(panel.id, card.id), 'nested panel')
  const nestedSlot = expectDefined(graph.getChildren(nested.id)[0], 'nested slot')
  for (const id of Array.from(nestedSlot.childIds)) graph.deleteNode(id)
  const text = graph.createNode('TEXT', nestedSlot.id, { name: 'Card text', text: 'Card text' })
  graph.updateNode(nested.id, { componentPropertyAssignments: { [SLOT]: '' } })
  const instance = expectDefined(graph.createInstance(card.id, page.id), 'card instance')
  const copy = (id: string) => expectDefined(graph.getNode(id), id)
  const nestedCopy = copy(instanceLayerId(instance.id, [nested.id]))
  const slotCopy = expectDefined(graph.getChildren(nestedCopy.id)[0], 'slot copy')
  return { graph, card, nested, text, instance, nestedCopy, slotCopy }
}

const names = (graph: SceneGraph, node: SceneNode) =>
  graph.getChildren(node.id).map((child) => child.name)

describe('slot content a component gives a nested instance', () => {
  test('shows in its instances as copies named by the path Figma gives them', () => {
    const { graph, nested, text, instance, slotCopy } = cardWithFilledPanel()
    const copied = expectDefined(graph.getChildren(slotCopy.id)[0], 'copied text')

    expect(copied.id).toBe(instanceLayerId(instance.id, [nested.id, text.id]))
    expect(instanceLayerSource(graph, copied)).toBe(text)
    expect(ownsSlotContent(graph, slotCopy, SLOT)).toBe(false)
  })

  test('follows the component', () => {
    const { graph, card, text, slotCopy } = cardWithFilledPanel()

    graph.updateNode(text.id, { text: 'Edited' })
    graph.syncInstances(card.id)

    expect(graph.getChildren(slotCopy.id).map((child) => child.text)).toEqual(['Edited'])
  })

  test('becomes the instance’s own once claimed, and the component’s again once reset', () => {
    const { graph, card, nested, text, instance, slotCopy } = cardWithFilledPanel()
    const scope = slotScope(graph, slotCopy.id)
    if (scope.kind !== 'slot') throw new Error('Expected a slot')

    claimSlotContent(graph, scope)
    graph.updateNode(text.id, { name: 'Edited' })
    graph.syncInstances(card.id)

    expect(ownsSlotContent(graph, slotCopy, slotPropertyId(slotCopy))).toBe(true)
    const field = assignmentOverrideField(SLOT)
    expect(hasInstanceOverride(instance.instanceOverrides, [nested.id], field)).toBe(true)
    expect(names(graph, slotCopy)).toEqual(['Card text'])

    resetSlotContent(graph, scope)

    expect(ownsSlotContent(graph, slotCopy, SLOT)).toBe(false)
    expect(hasInstanceOverride(instance.instanceOverrides, [nested.id], field)).toBe(false)
    expect(names(graph, slotCopy)).toEqual(['Edited'])
  })
})

describe('a slot a component filled in a nested instance swapped since', () => {
  test('shows the default of the component swapped in once reset, and follows it', () => {
    const { graph, card, nestedCopy } = cardWithFilledPanel()
    const page = graph.getPages()[0]
    const wide = graph.createNode('COMPONENT', page.id, {
      name: 'Wide panel',
      componentPropertyDefinitions: [{ id: SLOT, name: 'Content', type: 'SLOT', defaultValue: '' }]
    })
    const wideSlot = graph.createNode('FRAME', wide.id, {
      name: 'Content',
      componentPropertyReferences: [{ propertyId: SLOT, field: 'SLOT_CONTENT' }]
    })
    const wideDefault = graph.createNode('TEXT', wideSlot.id, { name: 'Wide default' })
    graph.swapInstanceComponent(nestedCopy.id, wide.id)
    const [slot] = graph.getChildren(nestedCopy.id)
    const scope = slotScope(graph, slot.id)
    if (scope.kind !== 'slot') throw new Error('Expected a slot')

    resetSlotContent(graph, scope)

    expect(ownsSlotContent(graph, slot, SLOT)).toBe(false)
    expect(names(graph, slot)).toEqual(['Wide default'])
    graph.updateNode(wideDefault.id, { name: 'Edited' })
    for (const component of [card, wide]) graph.syncInstances(component.id)
    expect(names(graph, slot)).toEqual(['Edited'])
  })
})

describe('a slot of an instance a component placed in a nested instance’s slot', () => {
  /** Card fills its Panel's slot with a Badge instance, whose own slot shows its default. */
  function cardWithBadgeInPanel() {
    const graph = new SceneGraph()
    const page = graph.getPages()[0]
    const badge = graph.createNode('COMPONENT', page.id, {
      name: 'Badge',
      componentPropertyDefinitions: [
        { id: 'badge:content', name: 'Content', type: 'SLOT', defaultValue: '' }
      ]
    })
    const badgeSlot = graph.createNode('FRAME', badge.id, {
      name: 'Content',
      componentPropertyReferences: [{ propertyId: 'badge:content', field: 'SLOT_CONTENT' }]
    })
    graph.createNode('TEXT', badgeSlot.id, { name: 'One', text: 'One' })
    const panel = graph.createNode('COMPONENT', page.id, {
      name: 'Panel',
      componentPropertyDefinitions: [{ id: SLOT, name: 'Content', type: 'SLOT', defaultValue: '' }]
    })
    graph.createNode('FRAME', panel.id, {
      name: 'Content',
      componentPropertyReferences: [{ propertyId: SLOT, field: 'SLOT_CONTENT' }]
    })
    const card = graph.createNode('COMPONENT', page.id, { name: 'Card' })
    const nested = expectDefined(graph.createInstance(panel.id, card.id), 'nested panel')
    const nestedSlot = expectDefined(graph.getChildren(nested.id)[0], 'nested slot')
    const placed = expectDefined(graph.createInstance(badge.id, nestedSlot.id), 'placed badge')
    graph.updateNode(nested.id, { componentPropertyAssignments: { [SLOT]: '' } })
    const instance = expectDefined(graph.createInstance(card.id, page.id), 'card instance')
    const placedCopy = expectDefined(
      graph.getNode(instanceLayerId(instance.id, [nested.id, placed.id])),
      'placed badge copy'
    )
    const slotCopy = expectDefined(graph.getChildren(placedCopy.id)[0], 'badge slot copy')
    return { graph, slotCopy }
  }

  test('shows the Badge’s default again once claimed and reset', () => {
    const { graph, slotCopy } = cardWithBadgeInPanel()
    const scope = slotScope(graph, slotCopy.id)
    if (scope.kind !== 'slot') throw new Error('Expected a slot')
    expect(names(graph, slotCopy)).toEqual(['One'])

    claimSlotContent(graph, scope)
    resetSlotContent(graph, scope)

    expect(ownsSlotContent(graph, slotCopy, scope.propertyId)).toBe(false)
    expect(names(graph, slotCopy)).toEqual(['One'])
  })
})

describe('a nested instance in a slot its instance came to own', () => {
  /** A Card whose slot holds a Row with its own slot filled; the Card instance claims the slot. */
  function claimedCard() {
    const CARD_SLOT = 'card:content'
    const { graph, card, nested, text } = cardWithFilledPanel()
    const page = graph.getPages()[0]
    graph.updateNode(card.id, {
      componentPropertyDefinitions: [
        { id: CARD_SLOT, name: 'Card content', type: 'SLOT', defaultValue: '' }
      ]
    })
    const cardSlot = graph.createNode('FRAME', card.id, {
      name: 'Card content',
      componentPropertyReferences: [{ propertyId: CARD_SLOT, field: 'SLOT_CONTENT' }]
    })
    graph.insertChildAt(nested.id, cardSlot.id, 0)
    const instance = expectDefined(graph.createInstance(card.id, page.id), 'card instance')
    const frame = expectDefined(graph.getChildren(instance.id)[0], 'claimed slot')
    const row = expectDefined(graph.getChildren(frame.id)[0], 'nested copy')
    const rowSlot = expectDefined(graph.getChildren(row.id)[0], 'nested slot')
    const scope = slotScope(graph, frame.id)
    if (scope.kind !== 'slot') throw new Error('Expected a slot')
    return { graph, scope, nested, text, row, rowSlot }
  }

  test('owns the content of its slot once the slot around it is claimed', () => {
    const { graph, scope, rowSlot } = claimedCard()

    expect(ownsSlotContent(graph, rowSlot, SLOT)).toBe(false)
    claimSlotContent(graph, scope)

    expect(ownsSlotContent(graph, rowSlot, SLOT)).toBe(true)
  })

  test('keeps that content when its component syncs and the layer it copied changes', () => {
    const { graph, scope, text, row, rowSlot } = claimedCard()
    claimSlotContent(graph, scope)

    graph.updateNode(text.id, { name: 'Renamed in the Card' })
    graph.syncInstances(expectDefined(row.componentId, 'component'))

    expect(names(graph, rowSlot)).toEqual(['Card text'])
  })

  test('shows its component’s default once its slot is reset, and follows it', () => {
    const { graph, scope, row, rowSlot } = claimedCard()
    claimSlotContent(graph, scope)
    const inner = slotScope(graph, rowSlot.id)
    if (inner.kind !== 'slot') throw new Error('Expected a slot')

    resetSlotContent(graph, inner)

    expect(names(graph, rowSlot)).toEqual(['Default'])
    expect(ownsSlotContent(graph, rowSlot, SLOT)).toBe(false)
    const panel = expectDefined(graph.getNode(expectDefined(row.componentId, 'component')), 'panel')
    const panelSlot = expectDefined(graph.getChildren(panel.id)[0], 'panel slot')
    const content = expectDefined(graph.getChildren(panelSlot.id)[0], 'default')
    graph.updateNode(content.id, { name: 'Edited' })
    graph.syncInstances(panel.id)
    expect(names(graph, rowSlot)).toEqual(['Edited'])
  })
})
