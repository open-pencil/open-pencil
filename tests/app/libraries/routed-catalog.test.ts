import { describe, expect, test } from 'bun:test'

import 'fake-indexeddb/auto'

import { materializeLibraryAsset, type ComponentLibraryRevision } from '@open-pencil/core/library'
import { SceneGraph } from '@open-pencil/scene-graph'
import { createDeferred } from '@open-pencil/std/async'

import { RoutedLibraryCatalog } from '@/app/libraries/catalog/routed'
import { StorageLibraryCatalog } from '@/app/libraries/catalog/storage'

import { isolatedLibraryCache } from '#tests/helpers/libraries/cache'
import { MemoryObjects } from '#tests/helpers/libraries/objects'

function graph() {
  const result = new SceneGraph()
  result.createNode('COMPONENT', result.getPages()[0].id, {
    name: 'Button',
    componentKey: 'button'
  })
  return result
}

/** `graph()` with a wider button, so its revision differs from one of `graph()`. */
function widened() {
  const result = graph()
  const button = [...result.getAllNodes()].find((node) => node.componentKey === 'button')
  if (!button) throw new Error('The graph has no button')
  result.updateNode(button.id, { width: 200 })
  return result
}

/** Inserts every asset of `revision` into a new document, as placing its components does. */
function materializesEveryAsset(revision: ComponentLibraryRevision) {
  const consumer = new SceneGraph()
  for (const asset of revision.manifest.assets)
    materializeLibraryAsset(consumer, revision, asset.key)
}

describe('routed library catalog', () => {
  test('caches remote revisions for offline retrieval', async () => {
    const objects = new MemoryObjects()
    const remote = new StorageLibraryCatalog(objects)
    const local = isolatedLibraryCache()
    const routed = new RoutedLibraryCatalog(local)
    routed.useRemote('storage', remote)
    const published = await routed.publishRevision({
      libraryId: 'design-system',
      name: 'Design system',
      graph: graph()
    })
    objects.fail = true
    expect(
      (await routed.getRevision('design-system', published.manifest.revisionId)).manifest
    ).toEqual(published.manifest)
    expect(await routed.listLibraries()).toMatchObject([
      { libraryId: 'design-system', latestRevisionId: published.manifest.revisionId }
    ])
  })

  test('lists a remote library under its own source, not as one of this browser’s', async () => {
    const objects = new MemoryObjects()
    const local = isolatedLibraryCache()
    const routed = new RoutedLibraryCatalog(local)
    routed.useRemote('storage', new StorageLibraryCatalog(objects))
    await routed.publishRevision({ libraryId: 'remote', name: 'Remote', graph: graph() })
    routed.useLocal()
    await routed.publishRevision({ libraryId: 'own', name: 'Own', graph: graph() })

    expect((await routed.listLibraries()).map((library) => library.libraryId)).toEqual(['own'])

    // Offline, the source's libraries still come from what this browser cached of them, and only
    // those: a library published only here was never the source's.
    routed.useRemote('storage', new StorageLibraryCatalog(objects))
    objects.fail = true
    expect((await routed.listLibraries()).map((library) => library.libraryId)).toEqual(['remote'])
  })

  test('keeps a library published here under Local once Storage has it too', async () => {
    const local = isolatedLibraryCache()
    const routed = new RoutedLibraryCatalog(local)
    await routed.publishRevision({ libraryId: 'shared', name: 'Shared', graph: graph() })
    routed.useRemote('storage', new StorageLibraryCatalog(new MemoryObjects()))
    await routed.publishRevision({ libraryId: 'shared', name: 'Shared', graph: graph() })
    routed.useLocal()

    expect((await routed.listLibraries()).map((library) => library.libraryId)).toEqual(['shared'])
  })

  test('reads Storage’s latest offline for a library published here too', async () => {
    const objects = new MemoryObjects()
    const routed = new RoutedLibraryCatalog(isolatedLibraryCache())
    const own = await routed.publishRevision({
      libraryId: 'shared',
      name: 'Shared',
      graph: graph()
    })
    routed.useRemote('storage', new StorageLibraryCatalog(objects))
    const stored = await routed.publishRevision({
      libraryId: 'shared',
      name: 'Shared',
      graph: widened()
    })
    expect(stored.manifest.revisionId).not.toBe(own.manifest.revisionId)
    objects.fail = true

    expect((await routed.getRevision('shared')).manifest.revisionId).toBe(
      stored.manifest.revisionId
    )
    routed.useLocal()
    expect((await routed.getRevision('shared')).manifest.revisionId).toBe(own.manifest.revisionId)
  })

  test('lists Storage’s revision offline for a library published here too', async () => {
    const objects = new MemoryObjects()
    const routed = new RoutedLibraryCatalog(isolatedLibraryCache())
    await routed.publishRevision({ libraryId: 'shared', name: 'Shared', graph: graph() })
    routed.useRemote('storage', new StorageLibraryCatalog(objects))
    const stored = await routed.publishRevision({
      libraryId: 'shared',
      name: 'Shared',
      graph: widened()
    })
    objects.fail = true

    expect(await routed.listLibraries()).toMatchObject([
      { libraryId: 'shared', latestRevisionId: stored.manifest.revisionId }
    ])
  })

  test('reads no other source’s revision offline for one never read from Storage', async () => {
    const objects = new MemoryObjects()
    const routed = new RoutedLibraryCatalog(isolatedLibraryCache())
    await routed.publishRevision({ libraryId: 'shared', name: 'Shared', graph: graph() })
    routed.useRemote('storage', new StorageLibraryCatalog(objects))
    objects.fail = true

    await expect(routed.getRevision('shared')).rejects.toThrow('offline')
  })

  test('answers a read with the source it was made from, after a switch', async () => {
    const storage = new StorageLibraryCatalog(new MemoryObjects())
    const routed = new RoutedLibraryCatalog(isolatedLibraryCache())
    await routed.publishRevision({ libraryId: 'shared', name: 'Shared', graph: graph() })
    routed.useRemote('storage', storage)
    const stored = await routed.publishRevision({
      libraryId: 'shared',
      name: 'Shared',
      graph: widened()
    })
    const answered = createDeferred<undefined>()
    routed.useRemote('storage', {
      listLibraries: () => storage.listLibraries(),
      publishRevision: (input) => storage.publishRevision(input),
      async getRevision() {
        await answered.promise
        throw new Error('offline')
      }
    })

    const read = routed.getRevision('shared')
    routed.useLocal()
    answered.resolve(undefined)
    expect((await read).manifest.revisionId).toBe(stored.manifest.revisionId)
  })

  test('keeps a source’s copy offline after another source’s copy replaces it', async () => {
    const objects = new MemoryObjects()
    const routed = new RoutedLibraryCatalog(isolatedLibraryCache())
    routed.useRemote('storage', new StorageLibraryCatalog(objects))
    const stored = await routed.publishRevision({
      libraryId: 'shared',
      name: 'Shared',
      graph: graph()
    })
    routed.useRemote('cloud', new StorageLibraryCatalog(new MemoryObjects()))
    await routed.publishRevision({ libraryId: 'shared', name: 'Shared', graph: widened() })
    routed.useRemote('storage', new StorageLibraryCatalog(objects))
    objects.fail = true

    expect(await routed.listLibraries()).toMatchObject([
      { libraryId: 'shared', latestRevisionId: stored.manifest.revisionId }
    ])
    expect((await routed.getRevision('shared')).manifest.revisionId).toBe(
      stored.manifest.revisionId
    )
  })

  test('files a publication under the source it went to, after a switch', async () => {
    const objects = new MemoryObjects()
    const storage = new StorageLibraryCatalog(objects)
    const routed = new RoutedLibraryCatalog(isolatedLibraryCache())
    const sent = createDeferred<undefined>()
    routed.useRemote('storage', {
      listLibraries: () => storage.listLibraries(),
      getRevision: (libraryId, revisionId) => storage.getRevision(libraryId, revisionId),
      async publishRevision(input) {
        await sent.promise
        return storage.publishRevision(input)
      }
    })

    const publishing = routed.publishRevision({
      libraryId: 'shared',
      name: 'Shared',
      graph: graph()
    })
    routed.useLocal()
    sent.resolve(undefined)
    const stored = await publishing
    expect(await routed.listLibraries()).toEqual([])
    routed.useRemote('storage', storage)
    objects.fail = true
    expect(await routed.listLibraries()).toMatchObject([
      { libraryId: 'shared', latestRevisionId: stored.manifest.revisionId }
    ])
  })

  test('reads each source’s own name for a revision two sources publish', async () => {
    const objects = new MemoryObjects()
    const routed = new RoutedLibraryCatalog(isolatedLibraryCache())
    routed.useRemote('storage', new StorageLibraryCatalog(objects))
    const stored = await routed.publishRevision({
      libraryId: 'shared',
      name: 'Kit',
      graph: graph()
    })
    routed.useRemote('cloud', new StorageLibraryCatalog(new MemoryObjects()))
    const clouded = await routed.publishRevision({
      libraryId: 'shared',
      name: 'Team kit',
      graph: graph()
    })
    // A revision's ID covers its content alone, so both sources hold the same one.
    expect(clouded.manifest.revisionId).toBe(stored.manifest.revisionId)
    routed.useRemote('storage', new StorageLibraryCatalog(objects))
    objects.fail = true

    const offline = await routed.getRevision('shared')
    expect(offline.manifest.name).toBe('Kit')
    materializesEveryAsset(offline)
    expect((await routed.getRevision('shared', stored.manifest.revisionId)).manifest.name).toBe(
      'Kit'
    )
  })

  test('reads this browser’s own name for a revision Storage holds too', async () => {
    const routed = new RoutedLibraryCatalog(isolatedLibraryCache())
    const own = await routed.publishRevision({ libraryId: 'shared', name: 'Kit', graph: graph() })
    routed.useRemote('storage', new StorageLibraryCatalog(new MemoryObjects()))
    await routed.publishRevision({ libraryId: 'shared', name: 'Team kit', graph: graph() })
    routed.useLocal()

    const read = await routed.getRevision('shared', own.manifest.revisionId)
    expect(read.manifest.name).toBe('Kit')
    materializesEveryAsset(read)
  })

  test('does not replace corrupted remote revisions with cached data', async () => {
    const objects = new MemoryObjects()
    const remote = new StorageLibraryCatalog(objects)
    const local = isolatedLibraryCache()
    const routed = new RoutedLibraryCatalog(local)
    routed.useRemote('storage', remote)
    const published = await routed.publishRevision({
      libraryId: 'design-system',
      name: 'Design system',
      graph: graph()
    })
    const key = `open-pencil/libraries/design-system/revisions/${published.manifest.revisionId}.json`
    const bytes = objects.values.get(key)
    if (!bytes) throw new Error('Expected remote revision')
    objects.values.set(
      key,
      new TextEncoder().encode(new TextDecoder().decode(bytes).replace('Button', 'Corrupted'))
    )

    await expect(
      routed.getRevision('design-system', published.manifest.revisionId)
    ).rejects.toThrow('hash mismatch')
  })
})
