import { beforeAll, expect, test } from 'bun:test'

import { badgeSet, named } from '#core-tests/helpers/fig/badge-set'
import * as v from 'valibot'

import { exportFigFile, parseFigFile } from '@open-pencil/core/io/formats/fig'
import {
  canonicalLibraryNode,
  type ComponentLibraryRevision,
  createComponentPreview,
  createLibraryRevision,
  createLibraryUpdatePreview,
  createSelectiveLibraryRevision,
  discoverPublishableLibraryChanges,
  encodeStoredLibraryRevision,
  ensureLibraryAssetKeys,
  materializeLibraryAsset,
  readLibraryRevision,
  storedLibraryRevisionSchema,
  updateLibraryDefinitions
} from '@open-pencil/core/library'
import { initCodec } from '@open-pencil/kiwi/fig/codec'
import { SceneGraph, type SceneNode } from '@open-pencil/scene-graph'
import { expectDefined } from '@open-pencil/test-support/assert'

beforeAll(initCodec)

function keyedSet() {
  const graph = badgeSet()
  ensureLibraryAssetKeys(graph)
  const set = named(graph, 'Badge')
  graph.updateNode(set.id, {
    componentPropertyDefinitions: set.componentPropertyDefinitions.filter(
      ({ type }) => type !== 'INSTANCE_SWAP'
    )
  })
  const [label] = graph.getChildren(named(graph, 'Kind=Fancy').id)
  graph.updateNode(label.id, { text: 'Original wording' })
  return graph
}

const reopen = async (graph: SceneGraph) =>
  parseFigFile((await exportFigFile(graph)).slice().buffer, { populate: 'all' })

const publish = (graph: SceneGraph) =>
  createLibraryRevision({ libraryId: 'badges', name: 'Badges', graph })

const downloaded = async (revision: ComponentLibraryRevision) =>
  readLibraryRevision(
    v.parse(
      v.pipe(v.string(), v.parseJson(), storedLibraryRevisionSchema),
      JSON.stringify(encodeStoredLibraryRevision(revision))
    )
  )

const labelOf = (graph: SceneGraph, holder: SceneNode) => graph.getChildren(holder.id)[0]

const badgeKey = ({ manifest }: ComponentLibraryRevision) =>
  expectDefined(manifest.assets.find(({ name }) => name === 'Badge')).key

function badgeConsumer(revision: ComponentLibraryRevision) {
  const graph = new SceneGraph()
  materializeLibraryAsset(graph, revision, badgeKey(revision))
  const main = named(graph, 'Kind=Fancy')
  const instance = expectDefined(graph.createInstance(main.id, graph.getPages()[0].id))
  graph.updateNode(instance.id, { name: 'Library use' })
  return { graph, instance }
}

function expectDefaultsOverOwnContent(graph: SceneGraph) {
  const main = named(graph, 'Kind=Fancy')
  const label = labelOf(graph, main)
  expect(label.text).toBe('Original wording')
  graph.updateNode(label.id, { opacity: 0.5 })
  graph.syncInstances(main.id)
  const shown = labelOf(graph, named(graph, 'Library use'))
  expect([shown.text, shown.opacity]).toEqual(['Plain', 0.5])
  graph.updateNode(label.id, { text: 'Typed later' })
  graph.syncInstances(main.id)
  expect(labelOf(graph, named(graph, 'Library use')).text).toBe('Typed later')
}

test('a published revision says that instances show the default, not what the layer showed', async () => {
  const { graph } = await downloaded(await publish(await reopen(keyedSet())))
  expect(labelOf(graph, named(graph, 'Kind=Fancy')).componentPropertyReferences).toEqual([
    { propertyId: expect.any(String), field: 'TEXT', showsDefault: true }
  ])
  expect(labelOf(graph, named(graph, 'Kind=Plain')).componentPropertyReferences).toEqual([
    { propertyId: expect.any(String), field: 'TEXT' }
  ])
})

test('an asset hashes the references of its layers as the revision stores them', async () => {
  const { graph } = await publish(await reopen(keyedSet()))
  for (const layer of graph.getAllNodes()) {
    expect(canonicalLibraryNode(graph, layer)).toHaveProperty(
      'componentPropertyReferences',
      layer.componentPropertyReferences
    )
  }
})

test('a library variant remembers its own content in the document that uses it', async () => {
  const revision = await downloaded(await publish(await reopen(keyedSet())))
  const { graph } = badgeConsumer(revision)
  const reopened = await reopen(graph)
  expectDefaultsOverOwnContent(graph)
  expectDefaultsOverOwnContent(reopened)
})

test('an updated library variant remembers its own content', async () => {
  const sourceGraph = await reopen(keyedSet())
  const previous = await downloaded(await publish(sourceGraph))
  const { graph } = badgeConsumer(previous)
  sourceGraph.updateNode(named(sourceGraph, 'Kind=Fancy').id, { opacity: 0.8 })
  const next = await createSelectiveLibraryRevision({
    previous,
    sourceGraph,
    selectedAssetKeys: new Set([badgeKey(previous)]),
    name: 'Badges'
  })
  updateLibraryDefinitions(graph, await downloaded(next))
  expect(named(graph, 'Kind=Fancy').opacity).toBe(0.8)
  expectDefaultsOverOwnContent(graph)
})

test('a set kept from the previous revision keeps its hash and its instances’ defaults', async () => {
  const sourceGraph = await reopen(keyedSet())
  const previous = await downloaded(await publish(sourceGraph))
  const card = named(sourceGraph, 'Card')
  sourceGraph.updateNode(card.id, { opacity: 0.8 })
  const next = await createSelectiveLibraryRevision({
    previous,
    sourceGraph,
    selectedAssetKeys: new Set([expectDefined(card.componentKey)]),
    name: 'Badges'
  })
  const hashOf = ({ manifest }: ComponentLibraryRevision) =>
    manifest.assets.find(({ name }) => name === 'Badge')?.contentHash
  expect(hashOf(next)).toBe(hashOf(previous))
  expectDefaultsOverOwnContent(badgeConsumer(await downloaded(next)).graph)
})

test('previews of a library variant show the defaults', async () => {
  const revision = await downloaded(await publish(await reopen(keyedSet())))
  const tried = createComponentPreview(revision.graph, named(revision.graph, 'Kind=Fancy').id)
  const consumer = badgeConsumer(revision)
  const update = createLibraryUpdatePreview(consumer.graph, consumer.instance.id, revision)
  const texts = [
    [tried.graph, tried.instanceId] as const,
    [update.graph, update.currentNodeId] as const,
    [update.graph, update.updatedNodeId] as const
  ].map(([graph, id]) => labelOf(graph, expectDefined(graph.getNode(id))).text)
  expect(texts).toEqual(['Plain', 'Plain', 'Plain'])
})

test('a published revision does not hold the text a variant showed before it was replaced', async () => {
  const graph = await reopen(keyedSet())
  const main = named(graph, 'Kind=Fancy')
  graph.updateNode(graph.getChildren(main.id)[0].id, { text: 'Replacement' })
  graph.syncInstances(main.id)
  const stored = JSON.stringify(encodeStoredLibraryRevision(await publish(graph)))
  expect(stored).toContain('Replacement')
  expect(stored).not.toContain('Original wording')
  expect(stored).not.toContain('digest')
})

test('a set whose variant differs from the defaults has no changes to publish again', async () => {
  const graph = await reopen(keyedSet())
  const published = await publish(graph)
  for (const document of [graph, await reopen(graph)]) {
    const { changes } = await discoverPublishableLibraryChanges(published, document)
    expect(changes).toEqual([])
  }
})

test('a set whose instances turn to the default is a change to publish and to update to', async () => {
  const graph = await reopen(keyedSet())
  const main = named(graph, 'Kind=Fancy')
  graph.updateNode(graph.getChildren(main.id)[0].id, { text: 'Replacement' })
  graph.syncInstances(main.id)
  const previous = await publish(graph)
  const { key } = expectDefined(previous.manifest.assets.find(({ name }) => name === 'Badge'))

  const consumer = new SceneGraph()
  materializeLibraryAsset(consumer, previous, key)
  const instance = expectDefined(
    consumer.createInstance(named(consumer, 'Kind=Fancy').id, consumer.getPages()[0].id)
  )
  const label = () => consumer.getChildren(instance.id)[0].text
  expect(label()).toBe('Replacement')

  const sourceGraph = await reopen(graph)
  const { changes } = await discoverPublishableLibraryChanges(previous, sourceGraph)
  expect(changes.map(({ kind, asset }) => [kind, asset.key])).toContainEqual(['modified', key])

  const next = await createSelectiveLibraryRevision({
    previous,
    sourceGraph,
    selectedAssetKeys: new Set([key]),
    name: 'Badges'
  })
  updateLibraryDefinitions(consumer, next)
  expect(label()).toBe('Plain')
})

test('a default set to what the variants show leaves nothing to publish after a reopen', async () => {
  const graph = await reopen(keyedSet())
  const set = named(graph, 'Badge')
  graph.updateNode(set.id, {
    componentPropertyDefinitions: set.componentPropertyDefinitions.map((definition) =>
      definition.name === 'Label' ? { ...definition, defaultValue: 'Original wording' } : definition
    )
  })
  const [plainLabel] = graph.getChildren(named(graph, 'Kind=Plain').id)
  graph.updateNode(plainLabel.id, { text: 'Original wording' })
  graph.syncInstances(named(graph, 'Kind=Fancy').id)
  const { changes } = await discoverPublishableLibraryChanges(
    await publish(graph),
    await reopen(graph)
  )
  expect(changes).toEqual([])
})
