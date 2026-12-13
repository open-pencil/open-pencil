import { expect, test } from 'bun:test'

import { SceneGraph } from '@open-pencil/scene-graph'
import { hasInstanceOverride, recordInstanceOverride } from '@open-pencil/scene-graph/instances'
import {
  clearInstanceOverrides,
  cloneInstanceOverrideState
} from '@open-pencil/scene-graph/instances/overrides'
import { expectDefined } from '@open-pencil/test-support/assert'

function copies() {
  const graph = new SceneGraph()
  const page = graph.getPages()[0].id
  const master = graph.createNode('COMPONENT', page)
  const source = graph.createNode('TEXT', master.id, {
    fontFamily: 'Example',
    fontStyle: 'Text Regular',
    fontWeight: 400
  })
  const instance = expectDefined(graph.createInstance(master.id, page))
  const sibling = expectDefined(graph.createInstance(master.id, page))
  const [local] = graph.getChildren(instance.id)
  const [follower] = graph.getChildren(sibling.id)
  return { graph, master, source, instance, local, follower }
}

test('a named face follows its component unless overridden, and resumes following on reset', () => {
  const { graph, master, source, instance, local, follower } = copies()
  graph.updateNode(local.id, { fontStyle: 'Display Regular' })
  recordInstanceOverride(graph, local.id, ['fontStyle'])
  expect(hasInstanceOverride(graph, local.id, 'fontStyle')).toBe(true)
  graph.updateNode(source.id, { fontStyle: 'Book' })
  graph.syncInstances(master.id)
  expect([local.fontStyle, follower.fontStyle]).toEqual(['Display Regular', 'Book'])
  const instanceOverrides = cloneInstanceOverrideState(instance.instanceOverrides)
  clearInstanceOverrides(instanceOverrides)
  graph.updateNode(instance.id, { instanceOverrides })
  graph.syncInstances(master.id)
  expect(local.fontStyle).toBe('Book')
  graph.updateNode(source.id, { fontStyle: null })
  graph.syncInstances(master.id)
  expect([local.fontStyle, follower.fontStyle]).toEqual([null, null])
})

test('a face-only change drops the saved layout and outlines of the prior face', () => {
  const { graph, master, source, local, follower } = copies()
  const derivedTextGlyphs = [
    { x: 0, y: 8, fontSize: 12, firstCharacter: 0, commandsBlob: Uint8Array.of(0) }
  ]
  for (const copy of [local, follower])
    graph.updateNode(copy.id, {
      derivedLayout: { x: 1, y: 2, width: 30, height: 14 },
      derivedTextGlyphs
    })
  recordInstanceOverride(graph, local.id, ['fontStyle'])
  graph.updateNode(source.id, { fontStyle: 'Book' })
  graph.syncInstances(master.id)
  expect(local.derivedTextGlyphs).toHaveLength(1)
  expect(local.derivedLayout?.width).toBe(30)
  expect(follower.derivedLayout).toBeNull()
  expect(follower.derivedTextGlyphs?.length ?? 0).toBe(0)
})

for (const [key, change] of [
  ['fontFamily', { fontFamily: 'Other' }],
  ['fontWeight', { fontWeight: 700 }],
  ['italic', { italic: true }]
] as const) {
  test(`overriding ${key} keeps the copy from adopting a different face name`, () => {
    const { graph, master, source, local, follower } = copies()
    graph.updateNode(local.id, { ...change, fontStyle: null })
    recordInstanceOverride(graph, local.id, [key])
    graph.updateNode(source.id, { fontStyle: 'Book' })
    graph.syncInstances(master.id)
    expect([local.fontStyle, follower.fontStyle]).toEqual([null, 'Book'])
  })
}
