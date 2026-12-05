import { describe, expect, test } from 'bun:test'

import { SceneGraph } from '@open-pencil/scene-graph'
import {
  emptyBehaviour,
  groupLabel,
  listingEntries,
  listingPlace,
  listingTwins,
  readListingPart,
  withBehaviour,
  withListingPart,
  type BehaviourKind
} from '@open-pencil/scene-graph/behaviours'
import { contentPluginData } from '@open-pencil/scene-graph/plugin-data'

/** A menu's content: a label, a separator, and a group named by its label, holding an item. */
function content() {
  const graph = new SceneGraph()
  const list = graph.createNode('FRAME', graph.getPages()[0].id, { name: 'Content' })
  const mark = (parentId: string, name: string, part?: 'group' | 'label' | 'separator') => {
    const layer = graph.createNode('FRAME', parentId, { name })
    if (part) graph.updateNode(layer.id, { pluginData: withListingPart(layer, part) })
    return layer
  }
  mark(list.id, 'Heading', 'label')
  mark(list.id, 'Line', 'separator')
  const group = mark(list.id, 'Group', 'group')
  const label = mark(group.id, 'Title', 'label')
  mark(group.id, 'Profile')
  mark(list.id, 'Log out')
  return { graph, list, group, label }
}

describe('listing parts', () => {
  test('list a menu’s layers in order, each group’s right after it, unmarked ones as items', () => {
    const { graph, list, group } = content()
    expect(
      listingEntries(graph, list.id).map(({ node, part, group: of }) => [
        node.name,
        part,
        of?.id === group.id
      ])
    ).toEqual([
      ['Heading', 'label', false],
      ['Line', 'separator', false],
      ['Group', 'group', false],
      ['Title', 'label', true],
      ['Profile', 'item', true],
      ['Log out', 'item', false]
    ])
  })

  test('a group is named by its first label', () => {
    const { graph, group, label } = content()
    expect(groupLabel(graph, group.id)?.id).toBe(label.id)
  })

  test('the mark is content that travels with the layer, and clears back to an item', () => {
    const { graph, label } = content()
    expect(contentPluginData(label.pluginData).map(({ key }) => key)).toEqual(['listingPart'])
    const cleared = withListingPart(label, undefined)
    expect(readListingPart({ pluginData: cleared })).toBeUndefined()
    expect(readListingPart(graph.getNode(label.id) ?? label)).toBe('label')
  })
})

/**
 * A main component of a kind with a trigger and a content slot, and for a select a viewport slot
 * inside the content, holding a label, a group with an item, a plain frame with an item, and an
 * item.
 */
function control(kind: BehaviourKind, viewport = false) {
  const graph = new SceneGraph()
  const component = graph.createNode('COMPONENT', graph.getPages()[0].id, { name: 'Control' })
  const slot = (parentId: string, name: string, propertyId: string) =>
    graph.createNode('FRAME', parentId, {
      name,
      componentPropertyReferences: [{ propertyId, field: 'SLOT_CONTENT' }]
    })
  slot(component.id, 'Trigger', 'trigger-slot')
  const content = slot(component.id, 'Content', 'content-slot')
  const list = viewport ? slot(content.id, 'Viewport', 'viewport-slot') : content
  graph.updateNode(component.id, {
    pluginData: withBehaviour(component, {
      ...emptyBehaviour(kind),
      parts: {
        trigger: 'trigger-slot',
        content: 'content-slot',
        ...(viewport ? { viewport: 'viewport-slot' } : {})
      }
    })
  })
  const label = graph.createNode('TEXT', list.id, { name: 'Label' })
  graph.updateNode(label.id, { pluginData: withListingPart(label, 'label') })
  const group = graph.createNode('FRAME', list.id, { name: 'Group' })
  graph.updateNode(group.id, { pluginData: withListingPart(group, 'group') })
  const grouped = graph.createNode('FRAME', group.id, { name: 'Profile' })
  const box = graph.createNode('FRAME', list.id, { name: 'Box' })
  const boxed = graph.createNode('FRAME', box.id, { name: 'Inside' })
  const item = graph.createNode('FRAME', list.id, { name: 'Log out' })
  return { graph, component, content, list, label, group, grouped, boxed, item }
}

describe('listing place', () => {
  test('a menu’s content children and its groups’ children are entries, with their parts', () => {
    const { graph, component, list, label, group, grouped, item } = control('dropdownMenu')
    const place = (node: { id: string }) => {
      const found = listingPlace(graph, graph.getNode(node.id) ?? component)
      return found && [found.owner.id, found.kind, found.list.id, found.part]
    }
    expect(place(label)).toEqual([component.id, 'dropdownMenu', list.id, 'label'])
    expect(place(group)).toEqual([component.id, 'dropdownMenu', list.id, 'group'])
    expect(place(grouped)).toEqual([component.id, 'dropdownMenu', list.id, 'item'])
    expect(place(item)).toEqual([component.id, 'dropdownMenu', list.id, 'item'])
  })

  test('the listing itself, layers deeper in an entry, and other controls have no place', () => {
    const { graph, list, boxed } = control('dropdownMenu')
    expect(listingPlace(graph, list)).toBeUndefined()
    expect(listingPlace(graph, boxed)).toBeUndefined()
    const popover = control('popover')
    expect(listingPlace(popover.graph, popover.item)).toBeUndefined()
  })

  test('a select with a viewport lists the viewport’s children, not the content’s', () => {
    const { graph, content, list, item } = control('select', true)
    expect(listingPlace(graph, item)?.list.id).toBe(list.id)
    expect(listingPlace(graph, list)).toBeUndefined()
    expect(graph.getNode(list.parentId ?? '')?.id).toBe(content.id)
  })

  test('a layer of an instance takes its mark from the component, so it has no place', () => {
    const { graph, component } = control('dropdownMenu')
    const instance = graph.createInstance(component.id, graph.getPages()[0].id)
    if (!instance) throw new Error('No instance')
    const copy = [...graph.getAllNodes()].find(
      (node) => node.name === 'Label' && graph.isDescendant(node.id, instance.id)
    )
    expect(copy && readListingPart(copy)).toBe('label')
    expect(copy && listingPlace(graph, copy)).toBeUndefined()
  })

  test('a mark changed on the component reaches its instances when they sync', () => {
    const { graph, component, label, item } = control('dropdownMenu')
    const instance = graph.createInstance(component.id, graph.getPages()[0].id)
    if (!instance) throw new Error('No instance')
    graph.updateNode(label.id, { pluginData: withListingPart(label, undefined) })
    graph.updateNode(item.id, { pluginData: withListingPart(item, 'separator') })
    graph.syncInstances(component.id)
    const copyOf = (name: string) => {
      const copy = [...graph.getAllNodes()].find(
        (node) => node.name === name && graph.isDescendant(node.id, instance.id)
      )
      if (!copy) throw new Error(`No copy of ${name}`)
      return copy
    }
    expect(readListingPart(copyOf('Label'))).toBeUndefined()
    expect(readListingPart(copyOf('Log out'))).toBe('separator')
  })
})

describe('listing twins', () => {
  test('a layer of a variant has a twin at its path in each other variant of the set', () => {
    const graph = new SceneGraph()
    const set = graph.createNode('COMPONENT_SET', graph.getPages()[0].id, { name: 'Menu' })
    const headings = ['Open=No', 'Open=Yes'].map((name) => {
      const variant = graph.createNode('COMPONENT', set.id, { name })
      const content = graph.createNode('FRAME', variant.id, { name: 'Content' })
      return graph.createNode('TEXT', content.id, { name: 'Heading' })
    })
    const [closed, open] = headings
    expect(listingTwins(graph, open).map((node) => node.id)).toEqual([closed.id, open.id])
    const lone = control('dropdownMenu')
    expect(listingTwins(lone.graph, lone.label).map((node) => node.id)).toEqual([lone.label.id])
  })
})
