import { expect, test } from 'bun:test'

import {
  combinedSet,
  combinedSetWithDirectBinding,
  componentWithOwnDefaults
} from '#fig-tests/helpers/combined-set'
import { INTERNAL_PAGE, PAGE } from '#fig-tests/helpers/scene-graph-crate/documents'

import { materializeDocument } from '@open-pencil/fig'
import type { NodeChange } from '@open-pencil/kiwi/fig/codec'
import type { SceneGraph } from '@open-pencil/scene-graph'

const ROOT = { sessionID: 0, localID: 0 }

function open(records: NodeChange[]): SceneGraph {
  return materializeDocument([
    { guid: ROOT, type: 'DOCUMENT' },
    { guid: PAGE, type: 'CANVAS', parentIndex: { guid: ROOT, position: '!' } },
    {
      guid: INTERNAL_PAGE,
      type: 'CANVAS',
      internalOnly: true,
      parentIndex: { guid: ROOT, position: '"' }
    },
    ...records
  ]).graph
}

function shown(graph: SceneGraph, holder: string) {
  const [label, dot, icon] = graph.getChildren(holder)
  return [label.text, dot.visible, icon.componentId]
}

test.each([
  ['on a page', PAGE],
  ['on Figma’s internal page', INTERNAL_PAGE]
])('a variant shows its own layers and its instances the set’s defaults, %s', (_, page) => {
  const graph = open(combinedSet(page))
  expect(['1:51', '1:70', '1:71'].map((id) => shown(graph, id))).toEqual([
    ['Fancy', true, '1:5'],
    ['Plain', false, '1:5'],
    ['Mine', true, '1:3']
  ])
})

test('an instance keeps its variant’s text bound to the set’s property directly when it syncs', () => {
  const graph = open(combinedSetWithDirectBinding())
  const label = () => graph.getChildren('1:70')[0].text
  expect(label()).toBe('Fancy')
  graph.syncInstances('1:51')
  expect(label()).toBe('Fancy')
})

test('a component outside a set shows its own properties’ defaults, as its instance does', () => {
  const graph = open(componentWithOwnDefaults())
  const shownIn = (id: string) => {
    const [label, icon] = graph.getChildren(id)
    return [label.text, icon.componentId]
  }
  expect(['1:3', '1:5'].map(shownIn)).toEqual([
    ['Default', '1:7'],
    ['Default', '1:7']
  ])
})
