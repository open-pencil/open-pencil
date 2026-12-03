import { describe, expect, test } from 'bun:test'

import { SceneGraph } from '@open-pencil/scene-graph'
import {
  groupLabel,
  listingEntries,
  readListingPart,
  withListingPart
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
