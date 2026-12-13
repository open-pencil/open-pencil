import { describe, expect, test, vi } from 'bun:test'

import { createLibraryRevision } from '@open-pencil/core/library'
import { SceneGraph } from '@open-pencil/scene-graph'
import { createDeferred } from '@open-pencil/std/async'
import { compareCodeUnits } from '@open-pencil/std/strings'
import { asDouble } from '@open-pencil/test-support/doubles'

import type { StorageAdapter } from '@/app/integrations/storage/types'
import * as places from '@/app/libraries/places/bucket'
import {
  bucketLibraries,
  noteBucketLibrary,
  type DocumentBucket
} from '@/app/libraries/places/bucket'
import { emitStorageWorkspaceEvent } from '@/app/storage/workspace/events'

import { MemoryObjects } from '#tests/helpers/libraries/objects'

/** A document of a bucket, reading and writing the bucket's small objects. */
function documentIn(objects: MemoryObjects, documentId: string): DocumentBucket {
  return {
    endpoint: 'https://s3.example.com',
    bucket: 'team',
    documentId,
    objects,
    // The pointers never read documents themselves.
    adapter: asDouble<StorageAdapter>({})
  }
}

async function revision(libraryId: string) {
  const graph = new SceneGraph()
  graph.createNode('COMPONENT', graph.getPages()[0].id, { name: 'Button', componentKey: 'button' })
  return createLibraryRevision({ libraryId, name: libraryId, graph })
}

describe('the libraries a bucket’s documents publish', () => {
  test('are listed with the document each lives in', async () => {
    const objects = new MemoryObjects()
    await noteBucketLibrary(documentIn(objects, 'doc-1'), await revision('design-system'))
    await noteBucketLibrary(documentIn(objects, 'doc-2'), await revision('brand'))

    const listed = await bucketLibraries(documentIn(objects, 'consumer'))
    const byId = listed.toSorted((a, b) =>
      compareCodeUnits(a.summary.libraryId, b.summary.libraryId)
    )
    expect(byId.map(({ summary, location }) => [summary.libraryId, location])).toEqual([
      [
        'brand',
        { kind: 'bucket', endpoint: 'https://s3.example.com', bucket: 'team', documentId: 'doc-2' }
      ],
      [
        'design-system',
        { kind: 'bucket', endpoint: 'https://s3.example.com', bucket: 'team', documentId: 'doc-1' }
      ]
    ])
  })

  test('keep a library ID with the first document that published it', async () => {
    const objects = new MemoryObjects()
    await noteBucketLibrary(documentIn(objects, 'doc-1'), await revision('design-system'))
    // The same document publishing again moves its note on.
    await noteBucketLibrary(documentIn(objects, 'doc-1'), await revision('design-system'))
    await expect(
      noteBucketLibrary(documentIn(objects, 'copy'), await revision('design-system'))
    ).rejects.toThrow('Another document in this bucket publishes design-system')
  })

  test('leave out a note the bucket can’t read', async () => {
    const objects = new MemoryObjects()
    await noteBucketLibrary(documentIn(objects, 'doc-1'), await revision('design-system'))
    objects.values.set('open_pencil_storage/libraries/broken.json', new TextEncoder().encode('{'))
    const listed = await bucketLibraries(documentIn(objects, 'consumer'))
    expect(listed.map(({ summary }) => summary.libraryId)).toEqual(['design-system'])
  })

  test('let a document publish over a note that can’t be read', async () => {
    const objects = new MemoryObjects()
    const key = 'open_pencil_storage/libraries/design-system.json'
    await objects.putObject(key, new TextEncoder().encode('{'), 'application/json')

    await noteBucketLibrary(documentIn(objects, 'doc-1'), await revision('design-system'))

    const [listed] = await bucketLibraries(documentIn(objects, 'consumer'))
    expect(listed?.location.documentId).toBe('doc-1')
  })

  test('give a new library ID to one of two documents publishing it at once', async () => {
    const objects = new MemoryObjects()
    const [first, second] = [await revision('design-system'), await revision('design-system')]
    // Both documents find no note before either writes one.
    const read = objects.getObject.bind(objects)
    let reads = 0
    const bothRead = createDeferred<undefined>()
    objects.getObject = async (key) => {
      const value = await read(key)
      if (++reads === 2) bothRead.resolve(undefined)
      await bothRead.promise
      return value
    }
    const results = await Promise.allSettled([
      noteBucketLibrary(documentIn(objects, 'doc-1'), first),
      noteBucketLibrary(documentIn(objects, 'doc-2'), second)
    ])
    expect(results.map((result) => result.status).toSorted()).toEqual(['fulfilled', 'rejected'])
    objects.getObject = read
    const [listed] = await bucketLibraries(documentIn(objects, 'consumer'))
    const winner = results[0].status === 'fulfilled' ? 'doc-1' : 'doc-2'
    expect(listed?.location).toMatchObject({ documentId: winner })
  })
})

describe('waiting for a bucket document’s upload', () => {
  test('reads again the save to wait for when its first read failed', async () => {
    const bucket = documentIn(new MemoryObjects(), 'doc-1')
    const save = vi
      .spyOn(places, 'bucketDocumentSave')
      .mockRejectedValueOnce(new Error('The database closed'))
      .mockResolvedValue({ revision: 1, uploaded: true })
    const uploaded = createDeferred<undefined>()
    try {
      places.onceBucketDocumentUploaded(bucket, () => uploaded.resolve(undefined))
      // The first check fails on its read; the upload is announced after it.
      for (let step = 0; step < 20; step++) await Promise.resolve()
      emitStorageWorkspaceEvent({ providerId: 's3', documentId: 'doc-1', kind: 'synced' })
      await uploaded.promise
      expect(save).toHaveBeenCalled()
    } finally {
      vi.restoreAllMocks()
    }
  })
})
