import { describe, expect, test } from 'bun:test'

import { SceneGraph, type SceneNode } from '@open-pencil/scene-graph'
import { applyComponentPropertyValue } from '@open-pencil/scene-graph/components'
import {
  hasLayerOverride,
  instanceLayerId,
  isInstanceLayerId,
  migrateInstanceLayers,
  parseInstanceLayerId,
  recordInstanceOverride,
  setLayerOverride
} from '@open-pencil/scene-graph/instances'
import { hasInstanceOverride } from '@open-pencil/scene-graph/instances/overrides'
import {
  claimSlotContent,
  clearSlotContent,
  isOwnedSlotContent,
  ownsSlotContent,
  resetSlotContent,
  slotPropertyId,
  slotScope
} from '@open-pencil/scene-graph/slots'
import { expectDefined } from '@open-pencil/test-support/assert'

import { observeWrites } from '../helpers/observe'

/** A component set with a Small and a Large variant, each with a `Content` slot. */
function panel(graph: SceneGraph, page: SceneNode) {
  const set = graph.createNode('COMPONENT_SET', page.id, { name: 'Panel' })
  const variant = (name: string, propertyId: string, slotName = 'Content') => {
    const component = graph.createNode('COMPONENT', set.id, {
      name,
      componentPropertyDefinitions: [
        { id: propertyId, name: slotName, type: 'SLOT', defaultValue: '' }
      ]
    })
    const slot = graph.createNode('FRAME', component.id, {
      name: slotName,
      componentPropertyReferences: [{ propertyId, field: 'SLOT_CONTENT' }]
    })
    graph.createNode('TEXT', slot.id, { name: 'Default', text: 'Default' })
    return component
  }
  return {
    small: variant('Size=Small', 'small:content'),
    large: variant('Size=Large', 'large:content'),
    other: variant('Size=Other', 'other:body', 'Body')
  }
}

function slotChildren(graph: SceneGraph, instance: SceneNode): string[] {
  const slot = graph.getChildren(instance.id).find((child) => slotPropertyId(child))
  return slot ? graph.getChildren(slot.id).map((child) => child.name) : []
}

/** An instance of `component` whose own content replaced the slot's default. */
function filled(graph: SceneGraph, page: SceneNode, component: SceneNode, propertyId: string) {
  const instance = graph.createInstance(component.id, page.id)
  if (!instance) throw new Error('No instance')
  const slot = graph.getChildren(instance.id)[0]
  for (const id of Array.from(slot.childIds)) graph.deleteNode(id)
  graph.createNode('TEXT', slot.id, { name: 'Mine', text: 'Mine' })
  graph.updateNode(instance.id, { componentPropertyAssignments: { [propertyId]: '' } })
  return instance
}

describe('instance slot content', () => {
  test('component sync keeps the content an instance owns', () => {
    const graph = new SceneGraph()
    const page = graph.getPages()[0]
    const { small } = panel(graph, page)
    const owned = filled(graph, page, small, 'small:content')
    const untouched = graph.createInstance(small.id, page.id)
    if (!untouched) throw new Error('No instance')

    const defaultText = graph.getChildren(graph.getChildren(small.id)[0].id)[0]
    graph.updateNode(defaultText.id, { name: 'Edited default' })
    graph.syncInstances(small.id)

    expect(slotChildren(graph, owned)).toEqual(['Mine'])
    expect(slotChildren(graph, untouched)).toEqual(['Edited default'])
  })

  test('a variant switch carries content to the slot of the same name', () => {
    const graph = new SceneGraph()
    const page = graph.getPages()[0]
    const { small, large } = panel(graph, page)
    const instance = filled(graph, page, small, 'small:content')

    graph.swapInstanceComponent(instance.id, large.id)

    expect(slotChildren(graph, instance)).toEqual(['Mine'])
    expect(instance.componentPropertyAssignments).toEqual({ 'large:content': '' })
  })

  test('content without a slot of the same name in the new component is dropped', () => {
    const graph = new SceneGraph()
    const page = graph.getPages()[0]
    const { small, other } = panel(graph, page)
    const instance = filled(graph, page, small, 'small:content')
    const mine = slotChildren(graph, instance)

    graph.swapInstanceComponent(instance.id, other.id)

    expect(mine).toEqual(['Mine'])
    expect(slotChildren(graph, instance)).toEqual(['Default'])
    expect(instance.componentPropertyAssignments).toEqual({})
    expect([...graph.getAllNodes()].filter((node) => node.name === 'Mine')).toEqual([])
  })
})

describe('slot scope', () => {
  function setup() {
    const graph = new SceneGraph()
    const page = graph.getPages()[0]
    const { small } = panel(graph, page)
    const instance = graph.createInstance(small.id, page.id)
    if (!instance) throw new Error('No instance')
    const [slot] = graph.getChildren(instance.id)
    const componentSlot = graph.getChildren(small.id)[0]
    return { graph, page, small, instance, slot, componentSlot }
  }
  const slotOf = (graph: SceneGraph, id: string) => {
    const scope = slotScope(graph, id)
    if (scope.kind !== 'slot') throw new Error(`Expected a slot, got ${scope.kind}`)
    return scope
  }

  test('classifies pages, component slots, instance slots, and the rest of an instance', () => {
    const { graph, page, instance, slot, componentSlot } = setup()
    const nested = graph.createNode('FRAME', slot.id, { name: 'Group' })
    expect(slotScope(graph, page.id).kind).toBe('free')
    expect(slotScope(graph, componentSlot.id).kind).toBe('free')
    expect(slotScope(graph, instance.id).kind).toBe('locked')
    expect(slotOf(graph, slot.id).frame.id).toBe(slot.id)
    expect(slotOf(graph, nested.id).frame.id).toBe(slot.id)
  })

  test('claiming keeps the content but stops it following the component', () => {
    const { graph, small, instance, slot } = setup()
    const [copied] = graph.getChildren(slot.id)
    const copiedId = copied.id
    expect(isInstanceLayerId(copied.id)).toBe(true)

    claimSlotContent(graph, slotOf(graph, slot.id))

    expect(ownsSlotContent(graph, slot)).toBe(true)
    expect(graph.getChildren(slot.id).map((child) => child.name)).toEqual(['Default'])
    // The content keeps the id it had as a copy, as Figma's does.
    expect(copied.id).toBe(copiedId)
    const defaultText = graph.getChildren(graph.getChildren(small.id)[0].id)[0]
    graph.updateNode(defaultText.id, { name: 'Edited default' })
    graph.syncInstances(small.id)
    expect(graph.getChildren(slot.id).map((child) => child.name)).toEqual(['Default'])
    expect(instance.componentPropertyAssignments).toEqual({ 'small:content': '' })
  })

  test('reset brings back the component content, and clear empties an owned slot', () => {
    const { graph, small, instance, slot } = setup()
    clearSlotContent(graph, slotOf(graph, slot.id))
    expect(graph.getChildren(slot.id)).toEqual([])
    expect(ownsSlotContent(graph, slot)).toBe(true)

    resetSlotContent(graph, slotOf(graph, slot.id))
    expect(graph.getChildren(slot.id).map((child) => child.name)).toEqual(['Default'])
    expect(instance.componentPropertyAssignments).toEqual({})
    const defaultText = graph.getChildren(graph.getChildren(small.id)[0].id)[0]
    expect(graph.getChildren(slot.id)[0].id).toBe(instanceLayerId(instance.id, [defaultText.id]))
  })
})

describe('claiming slot content reports the instance', () => {
  test('before its overrides change, and with an event', () => {
    const graph = new SceneGraph()
    const page = graph.getPages()[0]
    const { small } = panel(graph, page)
    const instance = graph.createInstance(small.id, page.id)
    if (!instance) throw new Error('No instance')
    const slot = graph.getChildren(instance.id)[0]
    const [content] = graph.getChildren(slot.id)
    setLayerOverride(graph, content, 'name')
    const scope = slotScope(graph, slot.id)
    if (scope.kind !== 'slot') throw new Error(`Expected a slot, got ${scope.kind}`)

    const seen = observeWrites(graph)
    claimSlotContent(graph, scope)
    seen.stop()

    const kept = seen.before.get(instance.id)
    const path = parseInstanceLayerId(content.id)?.path ?? []
    expect(kept && hasInstanceOverride(kept.overrides, path, 'name')).toBe(true)
    expect(hasLayerOverride(graph, content, 'name')).toBe(false)
    expect(seen.touched.has(instance.id)).toBe(true)
  })

  // Overrides are recorded on the outermost instance by path, and claimed content keeps its ids,
  // so what that instance overrides inside a nested instance in the slot still applies.
  test('overrides inside a nested instance in the content stay with the instance', () => {
    const graph = new SceneGraph()
    const page = graph.getPages()[0]
    const { small } = panel(graph, page)
    const card = graph.createNode('COMPONENT', page.id, { name: 'Card' })
    graph.createNode('RECTANGLE', card.id, { name: 'Inner' })
    const slotFrame = graph.getChildren(small.id)[0]
    graph.createInstance(card.id, slotFrame.id)
    const instance = graph.createInstance(small.id, page.id)
    if (!instance) throw new Error('No instance')
    const slot = graph.getChildren(instance.id)[0]
    const nested = graph.getChildren(slot.id).find((child) => child.type === 'INSTANCE')
    const inner = nested && graph.getChildren(nested.id)[0]
    if (!nested || !inner) throw new Error('No nested instance')
    graph.updateNode(inner.id, { opacity: 0.5 })
    recordInstanceOverride(graph, inner.id, ['opacity'])
    const scope = slotScope(graph, slot.id)
    if (scope.kind !== 'slot') throw new Error(`Expected a slot, got ${scope.kind}`)

    claimSlotContent(graph, scope)
    graph.syncInstances(card.id)

    expect(hasLayerOverride(graph, inner, 'opacity')).toBe(true)
    expect(inner.opacity).toBe(0.5)
  })
})

describe('content an instance claimed', () => {
  function claimed(graph: SceneGraph, page: SceneNode, component: SceneNode) {
    const instance = graph.createInstance(component.id, page.id)
    if (!instance) throw new Error('No instance')
    const slot = expectDefined(
      graph.getChildren(instance.id).find((child) => slotPropertyId(child))
    )
    const scope = slotScope(graph, slot.id)
    if (scope.kind !== 'slot') throw new Error(`Expected a slot, got ${scope.kind}`)
    claimSlotContent(graph, scope)
    return { instance, slot, scope }
  }

  test('keeps its text when the property the component layer serves changes', () => {
    const graph = new SceneGraph()
    const page = graph.getPages()[0]
    const { small } = panel(graph, page)
    const label = { id: 'label', name: 'Label', type: 'TEXT' as const, defaultValue: 'Default' }
    graph.updateNode(small.id, {
      componentPropertyDefinitions: [...small.componentPropertyDefinitions, label]
    })
    const defaultText = graph.getChildren(graph.getChildren(small.id)[0].id)[0]
    graph.updateNode(defaultText.id, {
      componentPropertyReferences: [{ propertyId: label.id, field: 'TEXT' }]
    })
    graph.syncInstances(small.id)
    const { instance, slot } = claimed(graph, page, small)

    applyComponentPropertyValue(graph, instance.id, label, 'Changed')

    expect(graph.getChildren(slot.id).map((child) => child.text)).toEqual(['Default'])
  })

  test('keeps its text when its component layer moves out and a property changes before sync', () => {
    const graph = new SceneGraph()
    const page = graph.getPages()[0]
    const { small } = panel(graph, page)
    const label = { id: 'label', name: 'Label', type: 'TEXT' as const, defaultValue: 'Default' }
    graph.updateNode(small.id, {
      componentPropertyDefinitions: [...small.componentPropertyDefinitions, label]
    })
    const side = graph.createNode('FRAME', small.id, { name: 'Side' })
    const defaultText = graph.getChildren(graph.getChildren(small.id)[0].id)[0]
    graph.updateNode(defaultText.id, {
      componentPropertyReferences: [{ propertyId: label.id, field: 'TEXT' }]
    })
    graph.syncInstances(small.id)
    const { instance, slot } = claimed(graph, page, small)

    graph.reparentNode(defaultText.id, side.id)
    applyComponentPropertyValue(graph, instance.id, label, 'Changed')

    expect(graph.getChildren(slot.id).map((child) => child.text)).toEqual(['Default'])
  })

  test('stays in the slot when its component layer moves out, which gets a new copy', () => {
    const graph = new SceneGraph()
    const page = graph.getPages()[0]
    const { small } = panel(graph, page)
    const side = graph.createNode('FRAME', small.id, { name: 'Side' })
    const defaultText = graph.getChildren(graph.getChildren(small.id)[0].id)[0]
    const { instance, slot } = claimed(graph, page, small)
    const [content] = graph.getChildren(slot.id)

    graph.reparentNode(defaultText.id, side.id)
    graph.syncInstances(small.id)

    expect(graph.getChildren(slot.id)).toHaveLength(1)
    expect(graph.getChildren(slot.id)[0]).toBe(content)
    expect(isInstanceLayerId(content.id)).toBe(false)
    const sideCopy = expectDefined(graph.getNode(instanceLayerId(instance.id, [side.id])))
    expect(graph.getChildren(sideCopy.id).map((child) => child.id)).toEqual([
      instanceLayerId(instance.id, [defaultText.id])
    ])
  })

  test('stays in the slot through a switch to another variant and back', () => {
    const graph = new SceneGraph()
    const page = graph.getPages()[0]
    const { small, large } = panel(graph, page)
    const { instance, slot } = claimed(graph, page, small)
    const [content] = graph.getChildren(slot.id)
    graph.updateNode(content.id, { name: 'Claimed', text: 'Claimed' })

    graph.swapInstanceComponent(instance.id, large.id)
    graph.swapInstanceComponent(instance.id, small.id)

    expect(slotChildren(graph, instance)).toEqual(['Claimed'])
    expect(graph.getNode(content.id)).toBe(content)
  })

  test('stays in a nested instance’s slot through a switch between variants that fill it too', () => {
    const graph = new SceneGraph()
    const page = graph.getPages()[0]
    const { small } = panel(graph, page)
    const set = graph.createNode('COMPONENT_SET', page.id, { name: 'Outer' })
    const variant = (name: string) => {
      const component = graph.createNode('COMPONENT', set.id, { name })
      const nested = expectDefined(graph.createInstance(small.id, component.id))
      const scope = slotScope(graph, graph.getChildren(nested.id)[0].id)
      if (scope.kind === 'slot') claimSlotContent(graph, scope)
      return component
    }
    const first = variant('State=First')
    const second = variant('State=Second')
    const outer = expectDefined(graph.createInstance(first.id, page.id))
    const nested = () => graph.getChildren(outer.id)[0]
    const scope = slotScope(graph, graph.getChildren(nested().id)[0].id)
    if (scope.kind !== 'slot') throw new Error('Expected a slot')
    claimSlotContent(graph, scope)
    const mine = graph.createNode('TEXT', scope.frame.id, { name: 'Mine' })

    graph.swapInstanceComponent(outer.id, second.id)

    expect(slotChildren(graph, nested())).toContain(mine.name)
  })

  test('reset drops what the instance overrode inside a nested instance in the slot', () => {
    const graph = new SceneGraph()
    const page = graph.getPages()[0]
    const { small } = panel(graph, page)
    const card = graph.createNode('COMPONENT', page.id, { name: 'Card' })
    const innerLayer = graph.createNode('RECTANGLE', card.id, { name: 'Inner' })
    graph.createInstance(card.id, graph.getChildren(small.id)[0].id)
    const { slot, scope } = claimed(graph, page, small)
    const nested = expectDefined(
      graph.getChildren(slot.id).find((child) => child.type === 'INSTANCE')
    )
    const inner = graph.getChildren(nested.id)[0]
    graph.updateNode(inner.id, { opacity: 0.5 })
    recordInstanceOverride(graph, inner.id, ['opacity'])

    resetSlotContent(graph, scope)
    graph.updateNode(innerLayer.id, { opacity: 0.25 })
    graph.syncInstances(card.id)

    const rebuilt = expectDefined(graph.getNode(inner.id))
    expect(hasLayerOverride(graph, rebuilt, 'opacity')).toBe(false)
    expect(rebuilt.opacity).toBe(0.25)
  })

  test('reset drops what the instance overrode on slot layers deleted since', () => {
    const graph = new SceneGraph()
    const page = graph.getPages()[0]
    const { small } = panel(graph, page)
    const card = graph.createNode('COMPONENT', page.id, { name: 'Card' })
    const innerLayer = graph.createNode('RECTANGLE', card.id, { name: 'Inner' })
    graph.createInstance(card.id, graph.getChildren(small.id)[0].id)
    const { slot, scope } = claimed(graph, page, small)
    const nested = expectDefined(
      graph.getChildren(slot.id).find((child) => child.type === 'INSTANCE')
    )
    const innerId = graph.getChildren(nested.id)[0].id
    graph.updateNode(innerId, { opacity: 0.5 })
    recordInstanceOverride(graph, innerId, ['opacity'])
    graph.deleteNode(nested.id)

    resetSlotContent(graph, scope)
    graph.updateNode(innerLayer.id, { opacity: 0.25 })
    graph.syncInstances(card.id)

    const rebuilt = expectDefined(graph.getNode(innerId))
    expect(hasLayerOverride(graph, rebuilt, 'opacity')).toBe(false)
    expect(rebuilt.opacity).toBe(0.25)
  })

  test('moved out of the slot stays there with its overrides when the slot is reset', () => {
    const graph = new SceneGraph()
    const page = graph.getPages()[0]
    const { small } = panel(graph, page)
    const card = graph.createNode('COMPONENT', page.id, { name: 'Card' })
    graph.createNode('RECTANGLE', card.id, { name: 'Inner' })
    graph.createInstance(card.id, graph.getChildren(small.id)[0].id)
    const { slot, scope } = claimed(graph, page, small)
    const moved = [...graph.getChildren(slot.id)]
    const nested = expectDefined(moved.find((child) => child.type === 'INSTANCE'))
    const [inner] = graph.getChildren(nested.id)
    graph.updateNode(inner.id, { opacity: 0.5 })
    recordInstanceOverride(graph, inner.id, ['opacity'])
    for (const child of moved) graph.reparentNode(child.id, page.id)

    resetSlotContent(graph, scope)
    graph.syncInstances(card.id)

    expect(moved.map((child) => child.parentId)).toEqual([page.id, page.id])
    expect(inner.opacity).toBe(0.5)
    expect(hasLayerOverride(graph, inner, 'opacity')).toBe(true)
    const rebuilt = graph.getChildren(slot.id)
    expect(rebuilt.map((child) => child.name)).toEqual(moved.map((child) => child.name))
    expect(rebuilt.some((child) => moved.includes(child))).toBe(false)
  })

  test('moved out of the slot stays there when a switch back draws its layer again', () => {
    const graph = new SceneGraph()
    const page = graph.getPages()[0]
    const { small, other } = panel(graph, page)
    const { instance, slot } = claimed(graph, page, small)
    const [content] = graph.getChildren(slot.id)
    graph.reparentNode(content.id, page.id)

    graph.swapInstanceComponent(instance.id, other.id)
    graph.swapInstanceComponent(instance.id, small.id)

    expect(content.parentId).toBe(page.id)
    expect(slotChildren(graph, instance)).toEqual(['Default'])
  })

  test('is found without hanging on a parent cycle in bad data', () => {
    const graph = new SceneGraph()
    const page = graph.getPages()[0]
    const outer = graph.createNode('FRAME', page.id)
    const inner = graph.createNode('FRAME', outer.id, {
      componentPropertyReferences: [{ propertyId: 'slot', field: 'SLOT_CONTENT' }]
    })
    const child = graph.createNode('RECTANGLE', inner.id)
    outer.parentId = inner.id

    expect(ownsSlotContent(graph, inner)).toBe(false)
    expect(isOwnedSlotContent(graph, child)).toBe(false)
  })
})

describe('slot content saved before copies were named by their paths', () => {
  test('a layer added in place of a removed default keeps its id when the graph loads again', () => {
    const graph = new SceneGraph()
    const page = graph.getPages()[0]
    const { small } = panel(graph, page)
    const instance = graph.createInstance(small.id, page.id)
    if (!instance) throw new Error('No instance')
    const slot = graph.getChildren(instance.id)[0]
    for (const id of Array.from(slot.childIds)) graph.deleteNode(id)
    const mine = graph.createNode('TEXT', slot.id, { name: 'Default', text: 'Mine' })
    graph.updateNode(instance.id, { componentPropertyAssignments: { 'small:content': '' } })
    const id = mine.id

    migrateInstanceLayers(graph)

    expect(mine.id).toBe(id)
    expect(isInstanceLayerId(mine.id)).toBe(false)
    expect(slotChildren(graph, instance)).toEqual(['Default'])
  })

  test('a nested instance swapped before its slot was claimed keeps the component swapped in', () => {
    const graph = new SceneGraph()
    const page = graph.getPages()[0]
    const { small } = panel(graph, page)
    const iconA = graph.createNode('COMPONENT', page.id, { name: 'Icon A' })
    const iconB = graph.createNode('COMPONENT', page.id, { name: 'Icon B' })
    const componentSlot = graph.getChildren(small.id)[0]
    const nested = expectDefined(graph.createInstance(iconA.id, componentSlot.id))
    const instance = expectDefined(graph.createInstance(small.id, page.id))
    const slot = graph.getChildren(instance.id)[0]
    const copy = expectDefined(graph.getNode(instanceLayerId(instance.id, [nested.id])))
    graph.swapInstanceComponent(copy.id, iconB.id)
    const scope = slotScope(graph, slot.id)
    if (scope.kind !== 'slot') throw new Error(`Expected a slot, got ${scope.kind}`)
    claimSlotContent(graph, scope)
    // A layer elsewhere still has an id of its own, so the graph is migrated.
    const other = expectDefined(graph.createInstance(iconA.id, page.id))
    graph.createNode('RECTANGLE', other.id, { name: 'Legacy' })

    migrateInstanceLayers(graph)

    expect(copy.componentId).toBe(iconB.id)
  })

  test('an instance placed in a slot names its copies too, so a sync does not copy them again', () => {
    const graph = new SceneGraph()
    const page = graph.getPages()[0]
    const item = graph.createNode('COMPONENT', page.id, { name: 'Item' })
    const label = graph.createNode('TEXT', item.id, { name: 'Item', text: 'Item' })
    const list = graph.createNode('COMPONENT', page.id, {
      name: 'List',
      componentPropertyDefinitions: [
        { id: 'list:items', name: 'Items', type: 'SLOT', defaultValue: '' }
      ]
    })
    const items = graph.createNode('FRAME', list.id, {
      name: 'Items',
      componentPropertyReferences: [{ propertyId: 'list:items', field: 'SLOT_CONTENT' }]
    })
    // As older graphs held them: copies under ids of their own, linked to their layers, and an
    // Item placed in the instance's slot, which copies its own layer the same way.
    const instance = graph.createNode('INSTANCE', page.id, {
      name: 'List',
      componentId: list.id,
      componentPropertyAssignments: { 'list:items': '' }
    })
    const itemsCopy = graph.createNode('FRAME', instance.id, {
      name: 'Items',
      componentId: items.id,
      componentPropertyReferences: [{ propertyId: 'list:items', field: 'SLOT_CONTENT' }]
    })
    const placed = graph.createNode('INSTANCE', itemsCopy.id, {
      name: 'Item',
      componentId: item.id
    })
    const labelCopy = graph.createNode('TEXT', placed.id, {
      name: 'Item',
      text: 'Item',
      componentId: label.id
    })

    migrateInstanceLayers(graph)
    graph.syncInstances(item.id)

    expect(isOwnedSlotContent(graph, placed)).toBe(true)
    expect(graph.getChildren(placed.id).map((child) => child.id)).toEqual([
      instanceLayerId(placed.id, [label.id])
    ])
    expect(graph.getNode(instanceLayerId(placed.id, [label.id]))).toBe(labelCopy)
  })
})
