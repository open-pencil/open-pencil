import { describe, expect, test } from 'bun:test'

import {
  bindLibraryRevision,
  createLibraryRevision,
  heldAssetHashes,
  heldLibraryVersion,
  materializeLibraryAsset,
  summarizeLibraryUpdate,
  type ComponentLibraryRevision
} from '@open-pencil/core/library'
import { SceneGraph } from '@open-pencil/scene-graph'

const LIBRARY = 'design-system'

function libraryGraph(label: string): SceneGraph {
  const graph = new SceneGraph()
  const page = graph.getPages()[0]
  const button = graph.createNode('COMPONENT', page.id, { name: 'Button', componentKey: 'button' })
  graph.createNode('TEXT', button.id, { name: 'Label', text: label })
  graph.createNode('COMPONENT', page.id, { name: 'Badge', componentKey: 'badge' })
  return graph
}

async function revisions(): Promise<[ComponentLibraryRevision, ComponentLibraryRevision]> {
  const first = await createLibraryRevision({
    libraryId: LIBRARY,
    name: 'Design system',
    graph: libraryGraph('Old'),
    publishedAt: '2026-01-01T00:00:00.000Z'
  })
  const next = await createLibraryRevision({
    libraryId: LIBRARY,
    name: 'Design system',
    graph: libraryGraph('New'),
    previousRevisionId: first.manifest.revisionId,
    publishedAt: '2026-01-02T00:00:00.000Z'
  })
  return [first, next]
}

const hashOf = (revision: ComponentLibraryRevision, key: string) =>
  revision.manifest.assets.find((asset) => asset.key === key)?.contentHash

describe('what a document keeps of the library version it uses', () => {
  test('keeps where the library is when it starts using a version of it', async () => {
    const [first] = await revisions()
    const consumer = new SceneGraph()
    const location = { kind: 'file' as const, path: '../design-system/library.fig' }
    consumer.enabledLibraries.set(LIBRARY, {
      libraryId: LIBRARY,
      revisionId: 'older',
      enabled: true,
      location
    })
    materializeLibraryAsset(consumer, first, 'button')
    const binding = consumer.enabledLibraries.get(LIBRARY)
    expect(binding?.location).toEqual(location)
    expect(binding?.revisionId).toBe(first.manifest.revisionId)
    expect(binding?.assets?.map((asset) => [asset.key, asset.contentHash]).sort()).toEqual(
      first.manifest.assets.map((asset) => [asset.key, asset.contentHash]).sort()
    )
  })

  test('tells what a newer version changes without the version in use', async () => {
    const [first, next] = await revisions()
    const consumer = new SceneGraph()
    bindLibraryRevision(consumer, first)
    const binding = consumer.enabledLibraries.get(LIBRARY)
    const held = binding && heldLibraryVersion(consumer, binding)
    if (!held) throw new Error('the document kept no assets')
    const changed = (summary: ReturnType<typeof summarizeLibraryUpdate>) =>
      summary?.changes.map((change) => [change.kind, change.asset.key])
    expect(changed(summarizeLibraryUpdate(held, next))).toEqual([['modified', 'button']])
    expect(changed(summarizeLibraryUpdate(held, next))).toEqual(
      changed(summarizeLibraryUpdate(first, next))
    )
  })

  test('keeps the hash of an asset copied from a version it no longer uses', async () => {
    const [first, next] = await revisions()
    const consumer = new SceneGraph()
    materializeLibraryAsset(consumer, first, 'button')
    // The document moves on, as when an update leaves this definition behind.
    bindLibraryRevision(consumer, next)
    expect(heldAssetHashes(consumer, LIBRARY)(first.manifest.revisionId, 'button')).toBe(
      hashOf(first, 'button')
    )
    // Nothing of an asset never copied from that version is kept.
    expect(heldAssetHashes(consumer, LIBRARY)(first.manifest.revisionId, 'badge')).toBeUndefined()
    expect(heldAssetHashes(consumer, LIBRARY)(next.manifest.revisionId, 'badge')).toBe(
      hashOf(next, 'badge')
    )
  })
})
