import { describe, expect, test } from 'bun:test'

import 'fake-indexeddb/auto'

import { SceneGraph } from '@open-pencil/scene-graph'

import type { LibraryObjectStore } from '@/app/integrations/storage'
import { RoutedLibraryCatalog } from '@/app/libraries/catalog/routed'
import { StorageLibraryCatalog } from '@/app/libraries/catalog/storage'

import { isolatedLibraryCache } from '#tests/helpers/libraries/cache'

class MemoryObjects implements LibraryObjectStore {
  readonly values = new Map<string, Uint8Array>()
  fail = false
  async getObject(key: string) {
    if (this.fail) throw new Error('offline')
    return this.values.get(key) ?? null
  }
  async putObject(key: string, bytes: Uint8Array) {
    if (this.fail) throw new Error('offline')
    this.values.set(key, new Uint8Array(bytes))
  }
  async listObjects(prefix: string) {
    if (this.fail) throw new Error('offline')
    return [...this.values]
      .filter(([key]) => key.startsWith(prefix))
      .map(([key, value]) => ({ key, size: value.byteLength, etag: null }))
  }
}

function graph() {
  const result = new SceneGraph()
  result.createNode('COMPONENT', result.getPages()[0].id, {
    name: 'Button',
    componentKey: 'button'
  })
  return result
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

    // Offline, the source's libraries still come from what this browser cached of them.
    routed.useRemote('storage', new StorageLibraryCatalog(objects))
    objects.fail = true
    expect((await routed.listLibraries()).map((library) => library.libraryId).sort()).toEqual([
      'own',
      'remote'
    ])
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
    const changed = graph()
    const button = [...changed.getAllNodes()].find((node) => node.componentKey === 'button')
    if (!button) throw new Error('The graph has no button')
    changed.updateNode(button.id, { width: 200 })
    const stored = await routed.publishRevision({
      libraryId: 'shared',
      name: 'Shared',
      graph: changed
    })
    expect(stored.manifest.revisionId).not.toBe(own.manifest.revisionId)
    objects.fail = true

    expect((await routed.getRevision('shared')).manifest.revisionId).toBe(
      stored.manifest.revisionId
    )
    routed.useLocal()
    expect((await routed.getRevision('shared')).manifest.revisionId).toBe(own.manifest.revisionId)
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
