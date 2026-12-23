import { describe, expect, test } from 'bun:test'

import { SceneGraph } from '@open-pencil/scene-graph'
import {
  getLayerOverride,
  hasInstanceOverride,
  instanceLayerId,
  isInstanceLayerId,
  recordInstanceOverride
} from '@open-pencil/scene-graph/instances'
import { slotScope } from '@open-pencil/scene-graph/slots'
import { getNodeOrThrow } from '@open-pencil/test-support/assert'

import { observeWrites } from '../helpers/observe'

/** A card whose tag's label the card's component overrides, and an instance of the card. */
function cardInstance() {
  const graph = new SceneGraph()
  const pageId = graph.getPages()[0].id
  const tag = graph.createNode('COMPONENT', pageId, { name: 'Tag' })
  const tagLabel = graph.createNode('TEXT', tag.id, { name: 'Label', text: 'Tag' })
  const card = graph.createNode('COMPONENT', pageId, { name: 'Card' })
  const nested = graph.createInstance(tag.id, card.id)
  if (!nested) throw new Error('No nested tag')
  const [nestedLabel] = graph.getChildren(nested.id)
  graph.updateNode(nestedLabel.id, { text: 'Práctica guiada' })
  recordInstanceOverride(graph, nestedLabel.id, ['text'])
  const instance = graph.createInstance(card.id, pageId)
  if (!instance) throw new Error('No instance')
  const [tagCopy] = graph.getChildren(instance.id)
  const [label] = graph.getChildren(tagCopy.id)
  return { graph, pageId, instance, tagCopy, label, tagLabel }
}

describe('detaching an instance', () => {
  test('gives a nested instance its component’s overrides under its own layers', () => {
    const { graph, instance, tagCopy, label, tagLabel } = cardInstance()

    graph.detachInstance(instance.id)

    // The nested instance stands on its own now, and its copies are named after it.
    expect(isInstanceLayerId(tagCopy.id)).toBe(false)
    expect(label.id).toBe(instanceLayerId(tagCopy.id, [tagLabel.id]))
    expect(hasInstanceOverride(graph, label.id, 'text')).toBe(true)
    expect([...tagCopy.instanceOverrides.layers.keys()]).toEqual([tagLabel.id])
    expect(label.text).toBe('Práctica guiada')
  })

  test('keeps what was changed on a nested layer before detaching', () => {
    const { graph, instance, tagCopy, label, tagLabel } = cardInstance()
    graph.updateNode(label.id, { text: 'Práctica libre', fontSize: 18 })
    recordInstanceOverride(graph, label.id, ['text', 'fontSize'])

    graph.detachInstance(instance.id)

    const fields = tagCopy.instanceOverrides.layers.get(tagLabel.id)
    expect([...(fields?.keys() ?? [])].sort()).toEqual(['fontSize', 'text'])
    expect(label.text).toBe('Práctica libre')
    graph.syncInstances(tagCopy.componentId ?? '')
    expect(label.text).toBe('Práctica libre')
  })

  test('leaves a swapped nested instance showing its new component, with no swap of its own', () => {
    const { graph, pageId, instance, tagCopy } = cardInstance()
    const badge = graph.createNode('COMPONENT', pageId, { name: 'Badge' })
    const badgeLabel = graph.createNode('TEXT', badge.id, { name: 'Label', text: 'Badge' })
    graph.swapInstanceComponent(tagCopy.id, badge.id)

    graph.detachInstance(instance.id)

    expect(getNodeOrThrow(graph, tagCopy.id).componentId).toBe(badge.id)
    expect(tagCopy.instanceOverrides.self.has('componentId')).toBe(false)
    expect(graph.getChildren(tagCopy.id).map((layer) => layer.id)).toEqual([
      instanceLayerId(tagCopy.id, [badgeLabel.id])
    ])
  })

  test('detaching a nested copy detaches the instances it sits in first', () => {
    const { graph, instance, tagCopy } = cardInstance()
    const detached = graph.detachInstance(tagCopy.id)
    expect(detached?.type).toBe('FRAME')
    expect(graph.getNode(instance.id)?.type).toBe('FRAME')
    expect(getLayerOverride(graph, instance, 'componentId')).toBeUndefined()
  })

  test('reports the instance before rewriting it, and putting it back indexes it again', () => {
    const { graph, instance } = cardInstance()
    const componentId = instance.componentId
    const seen = observeWrites(graph)

    graph.detachInstance(instance.id)
    seen.stop()
    graph.restoreNodeProperties(instance.id, { type: 'INSTANCE', componentId }, [])

    expect(seen.before.has(instance.id)).toBe(true)
    expect(graph.getInstances(componentId ?? '').map((node) => node.id)).toEqual([instance.id])
  })
})

test('an instance whose component had a nested instance detached detaches into its layers', () => {
  const { graph, pageId, instance, tagCopy } = cardInstance()
  const card = getNodeOrThrow(graph, instance.componentId ?? '')
  const [nested] = graph.getChildren(card.id)
  graph.detachInstance(nested.id)
  graph.syncInstances(card.id)

  // The copy of the detached layer is a frame too, and its layer copies the component's own.
  expect([tagCopy.type, tagCopy.componentId]).toEqual(['FRAME', null])
  const [label] = graph.getChildren(tagCopy.id)
  expect(label.text).toBe('Práctica guiada')

  graph.detachInstance(instance.id)
  const [frame] = graph.getChildren(instance.id)
  const [ownLabel] = graph.getChildren(frame.id)
  expect([instance.type, frame.type, isInstanceLayerId(ownLabel.id)]).toEqual([
    'FRAME',
    'FRAME',
    false
  ])
  expect(ownLabel.text).toBe('Práctica guiada')
  expect(graph.getChildren(pageId)).toContain(instance)
})

test('a detached instance keeps the auto layout version of its component', () => {
  const graph = new SceneGraph()
  const pageId = graph.getPages()[0].id
  const component = graph.createNode('COMPONENT', pageId, {
    layoutMode: 'HORIZONTAL',
    shrinksPastPadding: true
  })
  graph.createNode('FRAME', component.id, { layoutMode: 'VERTICAL', shrinksPastPadding: true })
  const instance = graph.createInstance(component.id, pageId)
  if (!instance) throw new Error('No instance')
  graph.detachInstance(instance.id)
  const [row] = graph.getChildren(instance.id)
  expect([instance.shrinksPastPadding, row.shrinksPastPadding]).toEqual([true, true])
})

test('detached layers follow no property of the component, so its slot is a plain frame', () => {
  const graph = new SceneGraph()
  const page = graph.getPages()[0].id
  const slotted = (name: string) => {
    const component = graph.createNode('COMPONENT', page, {
      name,
      componentPropertyDefinitions: [
        { id: `${name}:slot`, name: 'Slot', type: 'SLOT', defaultValue: '' },
        { id: `${name}:shown`, name: 'Shown', type: 'BOOLEAN', defaultValue: 'true' }
      ]
    })
    const slot = graph.createNode('FRAME', component.id, {
      name: `${name} slot`,
      componentPropertyReferences: [{ propertyId: `${name}:slot`, field: 'SLOT_CONTENT' }]
    })
    return { component, slot }
  }
  const tag = slotted('Tag')
  const card = slotted('Card')
  const nested = graph.createInstance(tag.component.id, card.component.id, {
    name: 'Nested',
    componentPropertyReferences: [{ propertyId: 'Card:shown', field: 'VISIBLE' }]
  })
  const outer = graph.createInstance(slotted('Host').component.id, page)
  if (!nested || !outer) throw new Error('No instance')
  const [outerSlot] = graph.getChildren(outer.id)
  const instance = graph.createInstance(card.component.id, outerSlot.id)
  if (!instance) throw new Error('No instance')

  graph.detachInstance(instance.id)

  const [cardSlot, nestedCopy] = graph.getChildren(instance.id)
  const [tagSlot] = graph.getChildren(nestedCopy.id)
  expect(cardSlot.componentPropertyReferences).toEqual([])
  expect(nestedCopy.componentPropertyReferences).toEqual([])
  expect(tagSlot.componentPropertyReferences).toHaveLength(1)
  expect(card.slot.componentPropertyReferences).toHaveLength(1)
  expect(slotScope(graph, cardSlot.id)).toMatchObject({ kind: 'slot', frame: { id: outerSlot.id } })
})
