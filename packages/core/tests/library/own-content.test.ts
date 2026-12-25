import { beforeAll, expect, test } from 'bun:test'

import { badgeSet, named } from '#core-tests/helpers/fig/badge-set'

import { exportFigFile, parseFigFile } from '@open-pencil/core/io/formats/fig'
import {
  createLibraryRevision,
  createSelectiveLibraryRevision,
  discoverPublishableLibraryChanges,
  encodeStoredLibraryRevision,
  ensureLibraryAssetKeys,
  materializeLibraryAsset,
  updateLibraryDefinitions
} from '@open-pencil/core/library'
import { initCodec } from '@open-pencil/kiwi/fig/codec'
import { SceneGraph } from '@open-pencil/scene-graph'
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

test('a published revision does not hold the text a variant showed before it was replaced', async () => {
  const graph = await reopen(keyedSet())
  const main = named(graph, 'Kind=Fancy')
  graph.updateNode(graph.getChildren(main.id)[0].id, { text: 'Replacement' })
  graph.syncInstances(main.id)
  const stored = JSON.stringify(encodeStoredLibraryRevision(await publish(graph)))
  expect(stored).toContain('Replacement')
  expect(stored).not.toContain('Original wording')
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
