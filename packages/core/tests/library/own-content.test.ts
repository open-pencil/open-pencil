import { beforeAll, expect, test } from 'bun:test'

import { badgeSet, named } from '#core-tests/helpers/fig/badge-set'

import { exportFigFile, parseFigFile } from '@open-pencil/core/io/formats/fig'
import {
  createLibraryRevision,
  discoverPublishableLibraryChanges,
  encodeStoredLibraryRevision,
  ensureLibraryAssetKeys
} from '@open-pencil/core/library'
import { initCodec } from '@open-pencil/kiwi/fig/codec'
import type { SceneGraph } from '@open-pencil/scene-graph'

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
  const { changes } = await discoverPublishableLibraryChanges(await publish(graph), graph)
  expect(changes).toEqual([])
})
