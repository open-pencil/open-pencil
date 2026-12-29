import { describe, expect, test } from 'bun:test'

import { SceneGraph } from '#scene-graph/graph'
import { getLayerOverride, instanceLayerId, recordInstanceOverride } from '#scene-graph/instances'
import type { Interaction } from '#scene-graph/interactions'
import type { SceneNode } from '#scene-graph/types'

const open = (id: string, url = id): Interaction => ({
  id,
  trigger: { type: 'ON_CLICK' },
  actions: [{ type: 'URL', url, newTab: false }]
})

const urls = (node: SceneNode | null | undefined) =>
  node?.interactions.map(({ actions: [action] }) => (action.type === 'URL' ? action.url : null))

function button() {
  const graph = new SceneGraph()
  const page = graph.getPages()[0]
  const component = graph.createNode('COMPONENT', page.id, { interactions: [open('1:1', 'main')] })
  const label = graph.createNode('RECTANGLE', component.id, {
    interactions: [open('1:2', 'a'), open('1:3', 'b')]
  })
  const instance = graph.createInstance(component.id, page.id)
  if (!instance) throw new Error('No instance')
  const copyId = instanceLayerId(instance.id, [label.id])
  const edit = (id: string, interactions: Interaction[]) => {
    graph.updateNode(id, { interactions })
    recordInstanceOverride(graph, id, ['interactions'])
  }
  const change = (id: string, interactions: Interaction[]) => {
    graph.updateNode(id, { interactions })
    graph.syncInstances(component.id)
  }
  const copy = () => graph.getNode(copyId)
  return { graph, page, component, label, instance, copyId, copy, edit, change }
}

describe('interactions of an instance', () => {
  test('are its component’s, on itself and the layers inside it', () => {
    const { change, component, copy, instance, label } = button()
    expect(urls(instance)).toEqual(['main'])
    expect(urls(copy())).toEqual(['a', 'b'])

    change(component.id, [])
    change(label.id, [open('1:3', 'b2'), open('1:4', 'c')])
    expect(urls(instance)).toEqual([])
    expect(urls(copy())).toEqual(['b2', 'c'])
  })

  test('keep what the instance adds, changes, and removes, and follow the rest', () => {
    const { change, copy, copyId, edit, label } = button()
    edit(copyId, [open('1:2', 'mine'), open('9:1', 'added')])
    expect(urls(copy())).toEqual(['mine', 'added'])

    change(label.id, [open('1:2', 'a2'), open('1:3', 'b2'), open('1:4', 'c')])
    expect(urls(copy())).toEqual(['mine', 'c', 'added'])
  })

  test('are claimed one by one, and no longer once they match the component’s again', () => {
    const { copy, copyId, edit, graph, instance, label } = button()
    edit(copyId, [open('1:3', 'b')])
    const node = copy()
    if (!node) throw new Error('No copy')
    expect(getLayerOverride(graph, node, 'interactions/1:2')).toBeNull()
    expect(instance.instanceOverrides.layers.size).toBe(1)

    edit(copyId, label.interactions)
    expect(graph.getNode(instance.id)?.instanceOverrides.layers.size).toBe(0)
  })

  test('stay removed when the component gets one back that it had lost', () => {
    const { change, copy, copyId, edit, label } = button()
    edit(copyId, [open('1:3', 'b')])
    change(label.id, [open('1:3', 'b')])
    edit(copyId, [open('1:3', 'mine')])
    change(label.id, [open('1:2', 'a'), open('1:3', 'b')])
    expect(urls(copy())).toEqual(['mine'])
  })

  test('go with the component it is swapped to, beside its own', () => {
    const { edit, graph, instance, page } = button()
    const other = graph.createNode('COMPONENT', page.id, { interactions: [open('2:1', 'other')] })
    edit(instance.id, [open('9:1', 'added')])
    graph.swapInstanceComponent(instance.id, other.id)
    expect(urls(graph.getNode(instance.id))).toEqual(['other', 'added'])
    graph.syncInstances(other.id)
    expect(urls(graph.getNode(instance.id))).toEqual(['other', 'added'])
  })

  test('go with a nested instance’s swapped component, and keep what its layer adds', () => {
    const { component, edit, graph, page } = button()
    const card = graph.createNode('COMPONENT', page.id)
    const nested = graph.createInstance(component.id, card.id)
    const other = graph.createNode('COMPONENT', page.id, { interactions: [open('2:1', 'other')] })
    if (!nested) throw new Error('No nested instance')
    edit(nested.id, [...nested.interactions, open('9:1', 'added')])
    const outer = graph.createInstance(card.id, page.id)
    if (!outer) throw new Error('No outer instance')
    const copyId = instanceLayerId(outer.id, [nested.id])
    expect(urls(graph.getNode(copyId))).toEqual(['main', 'added'])

    graph.swapInstanceComponent(copyId, other.id)
    expect(urls(graph.getNode(copyId))).toEqual(['other', 'added'])
    graph.syncInstances(card.id)
    graph.syncInstances(other.id)
    expect(urls(graph.getNode(copyId))).toEqual(['other', 'added'])
  })
})
