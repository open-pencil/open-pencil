import { expect, test } from 'bun:test'

import {
  createLibraryRevision,
  createSelectiveLibraryRevision,
  materializeLibraryAsset,
  updateLibraryDefinitions
} from '@open-pencil/core/library'
import { SceneGraph, type SceneNode } from '@open-pencil/scene-graph'
import { expectDefined } from '@open-pencil/test-support/assert'

const publish = (graph: SceneGraph, assetIds?: string[]) =>
  createLibraryRevision({ libraryId: 'design-system', name: 'Design system', graph, assetIds })

const named = (graph: SceneGraph, name: string): SceneNode[] =>
  [...graph.getAllNodes()].filter((node) => node.name === name && node.type === 'COMPONENT')

/**
 * A document holding the library's host, after the library publishes only the component the host
 * uses, widened from 10 to 30.
 */
async function republishDependency(
  graph: SceneGraph,
  hostAssets: string[] | undefined,
  dependency: SceneNode,
  dependencyKey: string
) {
  const first = await publish(graph, hostAssets)
  const document = new SceneGraph()
  materializeLibraryAsset(document, first, 'host')
  graph.updateNode(dependency.id, { width: 30 })
  const next = await createSelectiveLibraryRevision({
    previous: first,
    sourceGraph: graph,
    selectedAssetKeys: new Set([dependencyKey]),
    name: 'Design system'
  })
  updateLibraryDefinitions(document, next)
  return { document, next }
}

test('a kept component draws the version of a component published beside it', async () => {
  const graph = new SceneGraph()
  const page = graph.getPages()[0].id
  const icon = graph.createNode('COMPONENT', page, {
    name: 'Icon',
    componentKey: 'icon',
    width: 10
  })
  const host = graph.createNode('COMPONENT', page, { name: 'Host', componentKey: 'host' })
  graph.createInstance(icon.id, host.id)

  const { document, next } = await republishDependency(graph, undefined, icon, 'icon')

  expect(named(next.graph, 'Icon').map((node) => node.width)).toEqual([30])
  expect(named(document, 'Icon').map((node) => node.width)).toEqual([30])
  const placed = expectDefined(
    document.getChildren(expectDefined(named(document, 'Host')[0]).id)[0]
  )
  expect(placed.width).toBe(30)
})

test('a variant edited after publishing only its host reaches the host once its set is published', async () => {
  const graph = new SceneGraph()
  const page = graph.getPages()[0].id
  const set = graph.createNode('COMPONENT_SET', page, { name: 'Badge', componentKey: 'badge' })
  const plain = graph.createNode('COMPONENT', set.id, {
    name: 'Variant=default',
    width: 10,
    componentPropertyValues: { Variant: 'default' }
  })
  const outline = graph.createNode('COMPONENT', set.id, {
    name: 'Variant=outline',
    componentPropertyValues: { Variant: 'outline' }
  })
  const host = graph.createNode('COMPONENT', page, { name: 'Host', componentKey: 'host' })
  graph.createInstance(outline.id, host.id)

  const { document, next } = await republishDependency(graph, [host.id], plain, 'badge')

  expect(next.manifest.assets.map((asset) => asset.key)).toEqual(['badge', 'host'])
  expect(named(document, 'Variant=default').map((node) => node.width)).toEqual([30])
})

test('a kept component keeps its own copy of a set that dropped the variant it uses', async () => {
  const graph = new SceneGraph()
  const page = graph.getPages()[0].id
  const set = graph.createNode('COMPONENT_SET', page, { name: 'Badge', componentKey: 'badge' })
  graph.createNode('COMPONENT', set.id, {
    name: 'Variant=default',
    componentPropertyValues: { Variant: 'default' }
  })
  const outline = graph.createNode('COMPONENT', set.id, {
    name: 'Variant=outline',
    componentPropertyValues: { Variant: 'outline' }
  })
  const host = graph.createNode('COMPONENT', page, { name: 'Host', componentKey: 'host' })
  graph.createInstance(outline.id, host.id)
  const first = await publish(graph)
  graph.deleteNode(outline.id)

  const next = await createSelectiveLibraryRevision({
    previous: first,
    sourceGraph: graph,
    selectedAssetKeys: new Set(['badge']),
    name: 'Design system'
  })

  const kept = expectDefined(named(next.graph, 'Host')[0])
  const placed = expectDefined(next.graph.getChildren(kept.id)[0])
  expect(next.graph.getNode(placed.componentId ?? '')?.name).toBe('Variant=outline')
})

test('a kept component draws the published set when the set drops a variant it does not use', async () => {
  const graph = new SceneGraph()
  const page = graph.getPages()[0].id
  const set = graph.createNode('COMPONENT_SET', page, { name: 'Badge', componentKey: 'badge' })
  const plain = graph.createNode('COMPONENT', set.id, {
    name: 'Variant=default',
    width: 10,
    componentPropertyValues: { Variant: 'default' }
  })
  const outline = graph.createNode('COMPONENT', set.id, {
    name: 'Variant=outline',
    componentPropertyValues: { Variant: 'outline' }
  })
  const host = graph.createNode('COMPONENT', page, { name: 'Host', componentKey: 'host' })
  graph.createInstance(plain.id, host.id)
  const first = await publish(graph)
  graph.deleteNode(outline.id)
  graph.updateNode(plain.id, { width: 30 })

  const next = await createSelectiveLibraryRevision({
    previous: first,
    sourceGraph: graph,
    selectedAssetKeys: new Set(['badge']),
    name: 'Design system'
  })

  expect(named(next.graph, 'Variant=default').map((node) => node.width)).toEqual([30])
  expect(named(next.graph, 'Variant=outline')).toEqual([])
  const kept = expectDefined(named(next.graph, 'Host')[0])
  const placed = expectDefined(next.graph.getChildren(kept.id)[0])
  expect(next.graph.getNode(placed.componentId ?? '')?.width).toBe(30)
})

test('a revision lists its assets in the library file’s order, whichever of them changed', async () => {
  const graph = new SceneGraph()
  const page = graph.getPages()[0].id
  for (const name of ['Button', 'Avatar', 'Card'])
    graph.createNode('COMPONENT', page, { name, componentKey: name.toLowerCase() })
  const first = await publish(graph)
  graph.updateNode(expectDefined(named(graph, 'Card')[0]).id, { width: 300 })
  graph.updateNode(expectDefined(named(graph, 'Button')[0]).id, { width: 200 })

  const next = await createSelectiveLibraryRevision({
    previous: first,
    sourceGraph: graph,
    selectedAssetKeys: new Set(['button', 'card']),
    name: 'Design system'
  })

  expect(next.manifest.assets.map((asset) => asset.name)).toEqual(['Button', 'Avatar', 'Card'])
})

test('an asset whose removal is not published keeps its place in the revision', async () => {
  const graph = new SceneGraph()
  const page = graph.getPages()[0].id
  for (const name of ['Button', 'Avatar', 'Card'])
    graph.createNode('COMPONENT', page, { name, componentKey: name.toLowerCase() })
  const first = await publish(graph)
  graph.deleteNode(expectDefined(named(graph, 'Avatar')[0]).id)
  graph.updateNode(expectDefined(named(graph, 'Button')[0]).id, { width: 200 })

  const next = await createSelectiveLibraryRevision({
    previous: first,
    sourceGraph: graph,
    selectedAssetKeys: new Set(['button']),
    name: 'Design system'
  })

  expect(next.manifest.assets.map((asset) => asset.name)).toEqual(['Button', 'Avatar', 'Card'])
})
