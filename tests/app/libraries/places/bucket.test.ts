import { describe, expect, test } from 'bun:test'

import { createLibraryRevision } from '@open-pencil/core/library'
import { SceneGraph } from '@open-pencil/scene-graph'
import { compareCodeUnits } from '@open-pencil/std/strings'

import type { LibraryObjectStore, StorageAdapter } from '@/app/integrations/storage/types'
import {
  bucketLibraries,
  noteBucketLibrary,
  type DocumentBucket
} from '@/app/libraries/places/bucket'

class MemoryObjects implements LibraryObjectStore {
  readonly values = new Map<string, Uint8Array>()
  async getObject(key: string) {
    return this.values.get(key) ?? null
  }
  async putObject(key: string, bytes: Uint8Array) {
    this.values.set(key, new Uint8Array(bytes))
  }
  async listObjects(prefix: string) {
    return [...this.values]
      .filter(([key]) => key.startsWith(prefix))
      .map(([key, value]) => ({ key, size: value.byteLength, etag: null }))
  }
}

/** A document of a bucket, reading and writing the bucket's small objects. */
function documentIn(objects: MemoryObjects, documentId: string): DocumentBucket {
  return {
    endpoint: 'https://s3.example.com',
    bucket: 'team',
    documentId,
    objects,
    // The pointers never read documents themselves.
    adapter: {} as StorageAdapter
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
})
