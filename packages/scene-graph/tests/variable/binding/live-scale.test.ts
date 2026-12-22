import { describe, expect, test } from 'bun:test'

import { SceneGraph, type SceneNode } from '@open-pencil/scene-graph'
import { createDefaultSourceMetadata } from '@open-pencil/scene-graph/node-defaults'
import { instanceScaleFactors, rescaleNodeTree } from '@open-pencil/scene-graph/scaling'
import { sharedStylePatch } from '@open-pencil/scene-graph/shared-styles'
import { expectDefined } from '@open-pencil/test-support/assert'
import { liveScaledTexts } from '@open-pencil/test-support/scaling'

const LIVE_SCALES = [
  [1.1, 1.1],
  [2.1, 0.7],
  [1.37, 2.9],
  [0.3, 1],
  [1.07, 1]
] as const

describe('lengths in instances rescaled live', () => {
  test.each(LIVE_SCALES)('%p inside %p take one level per instance', (inner, outer) => {
    const { graph, plain } = liveScaledTexts(inner, outer)

    expect(instanceScaleFactors(graph, plain)).toEqual([Math.fround(inner), Math.fround(outer)])
  })

  test.each(LIVE_SCALES)('a bound size %p inside %p matches its unbound twin', (inner, outer) => {
    const { plain, bound } = liveScaledTexts(inner, outer)

    expect(bound.fontSize).toBe(plain.fontSize)
  })

  test.each(LIVE_SCALES)('a style of the same size %p inside %p keeps it', (inner, outer) => {
    const { graph, page, plain } = liveScaledTexts(inner, outer)
    const style = graph.createNodeWithId('style:plain', 'TEXT', page, {
      sharedStyleType: 'TEXT',
      internalOnly: true,
      fontSize: 20,
      source: { ...createDefaultSourceMetadata(), id: 'style:plain' }
    })

    const patch = sharedStylePatch(graph, 'text', plain, 'style:plain', style)

    expect(patch.fontSize).toBe(plain.fontSize)
  })

  test('a detached layer an instance places keeps the scale it recorded', () => {
    const graph = new SceneGraph()
    const page = graph.getPages()[0].id
    const component = graph.createNode('COMPONENT', page, { width: 40, height: 20 })
    graph.createNode('TEXT', component.id, { text: 'Detached', fontSize: 20 })
    const holder = graph.createNode('COMPONENT', page, { width: 200, height: 100 })
    const nested = expectDefined(graph.createInstance(component.id, holder.id))
    rescaleNodeTree(graph, nested.id, 3)
    graph.detachInstance(nested.id)
    const placed = expectDefined(graph.createInstance(holder.id, page))
    rescaleNodeTree(graph, placed.id, 1.1)
    const frame = expectDefined(graph.getChildren(placed.id).at(0), 'detached frame')
    const text: SceneNode = expectDefined(graph.getChildren(frame.id).at(0), 'detached text')

    expect(instanceScaleFactors(graph, text)).toEqual([3, Math.fround(1.1)])
  })

  test('a style on a detached layer an instance places keeps its size', () => {
    const graph = new SceneGraph()
    const page = graph.getPages()[0].id
    const component = graph.createNode('COMPONENT', page, { width: 40, height: 20 })
    graph.createNode('TEXT', component.id, { text: 'Detached', fontSize: 20 })
    const holder = graph.createNode('COMPONENT', page, { width: 200, height: 100 })
    const nested = expectDefined(graph.createInstance(component.id, holder.id))
    rescaleNodeTree(graph, nested.id, 1.2)
    graph.detachInstance(nested.id)
    const placed = expectDefined(graph.createInstance(holder.id, page))
    rescaleNodeTree(graph, placed.id, 1.3)
    const frame = expectDefined(graph.getChildren(placed.id).at(0), 'detached frame')
    const text: SceneNode = expectDefined(graph.getChildren(frame.id).at(0), 'detached text')
    const style = graph.createNodeWithId('style:plain', 'TEXT', page, {
      sharedStyleType: 'TEXT',
      internalOnly: true,
      fontSize: 20,
      source: { ...createDefaultSourceMetadata(), id: 'style:plain' }
    })

    const patch = sharedStylePatch(graph, 'text', text, 'style:plain', style)

    expect(patch.fontSize).toBe(text.fontSize)
  })
})

describe('instance levels in bad data', () => {
  test('a parent cycle through instances ends the walk', () => {
    const graph = new SceneGraph()
    const outer = graph.createNode('INSTANCE', graph.getPages()[0].id, { componentScale: 2 })
    const inner = graph.createNode('INSTANCE', outer.id, { componentScale: 4 })
    const text = graph.createNode('TEXT', inner.id, { componentScale: 4 })
    graph.updateNode(outer.id, { parentId: inner.id })

    expect(instanceScaleFactors(graph, text).length).toBeLessThanOrEqual(graph.nodes.size)
  })

  test('a parent cycle without an instance ends the walk', () => {
    const graph = new SceneGraph()
    const first = graph.createNode('FRAME', graph.getPages()[0].id)
    const second = graph.createNode('FRAME', first.id)
    const text = graph.createNode('TEXT', second.id, { componentScale: 2 })
    graph.updateNode(first.id, { parentId: second.id })

    expect(instanceScaleFactors(graph, text)).toEqual([2])
  })
})
