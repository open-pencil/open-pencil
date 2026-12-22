import { afterAll, afterEach, beforeEach, describe, expect, test } from 'bun:test'

import 'fake-indexeddb/auto'
import { IDBFactory } from 'fake-indexeddb'

import { createIdbRecoveryStore } from '@/app/document/recovery/idb'
import { createMemoryRecoveryStore } from '@/app/document/recovery/memory'
import {
  getRecoveryStore,
  isRecoveryStoreMemoryFallback,
  resetRecoveryStoreForTests
} from '@/app/document/recovery/store'

/** An IndexedDB that exists but fails every open, as in some private windows. */
class BrokenFactory extends IDBFactory {
  override open(): IDBOpenDBRequest {
    throw new DOMException('IndexedDB is broken', 'UnknownError')
  }
}

describe('recovery store fallback', () => {
  const sharedFactory = globalThis.indexedDB

  afterEach(() => resetRecoveryStoreForTests())
  afterAll(() => {
    globalThis.indexedDB = sharedFactory
  })

  test('a cover that cannot be read leaves the store on IndexedDB', async () => {
    globalThis.indexedDB = new BrokenFactory()
    resetRecoveryStoreForTests()
    expect(await getRecoveryStore().readCover('copy')).toBeNull()
    expect(isRecoveryStoreMemoryFallback()).toBe(false)
  })

  test('a restored copy is claimed in memory once IndexedDB has failed', async () => {
    globalThis.indexedDB = new BrokenFactory()
    resetRecoveryStoreForTests()
    const store = getRecoveryStore()
    await store.write({
      id: 'copy',
      sessionId: 'crashed',
      documentName: 'Draft',
      figBytes: new Uint8Array([1, 2, 3])
    })
    expect(isRecoveryStoreMemoryFallback()).toBe(true)

    expect(await store.claim('copy', 'restoring', 'crashed')).toBe(true)

    expect((await store.list()).map((snapshot) => snapshot.sessionId)).toEqual(['restoring'])
  })
})

describe('recovery covers', () => {
  const sharedFactory = globalThis.indexedDB
  const cover = new Uint8Array([137, 80, 78, 71])
  const figBytes = new Uint8Array([1, 2, 3])

  afterAll(() => {
    globalThis.indexedDB = sharedFactory
  })

  test.each([
    ['IndexedDB', createIdbRecoveryStore],
    ['memory', createMemoryRecoveryStore]
  ])('a %s store keeps the cover of the last write until the copy goes', async (_, create) => {
    globalThis.indexedDB = new IDBFactory()
    const store = create()
    const copy = { id: 'copy', sessionId: 'one', documentName: 'Draft', figBytes }
    await store.write({ ...copy, cover })
    expect(await store.readCover('copy')).toEqual(cover)

    await store.write(copy)
    expect(await store.readCover('copy')).toBeNull()

    await store.write({ ...copy, cover })
    await store.remove('copy')
    expect(await store.readCover('copy')).toBeNull()
  })
})

const bytes = new Uint8Array([1, 2, 3, 4])

describe('document recovery store', () => {
  // Every file in a shard shares this process and its `indexedDB` global.
  // Another suite may leave the production recovery store's connection open
  // (createEditorStore() opens it), which would block a deleteDatabase() here
  // and queue our open() behind it until the test times out. A fresh factory
  // per test isolates this suite from that and from its own previous test.
  const sharedFactory = indexedDB

  beforeEach(() => {
    globalThis.indexedDB = new IDBFactory()
  })

  afterAll(() => {
    globalThis.indexedDB = sharedFactory
  })

  test('stores metadata and FIG bytes atomically in IndexedDB', async () => {
    const store = createIdbRecoveryStore()
    const metadata = await store.write({
      id: 'recovery-1',
      sessionId: 'session-1',
      documentName: 'Agent draft',
      figBytes: bytes
    })

    expect(metadata).toMatchObject({
      id: 'recovery-1',
      sessionId: 'session-1',
      documentName: 'Agent draft',
      byteLength: 4,
      formatVersion: 1
    })
    expect(await store.list()).toEqual([metadata])
    expect(await store.read('recovery-1')).toEqual({ ...metadata, figBytes: bytes })

    await store.remove('recovery-1')
    expect(await store.list()).toEqual([])
    expect(await store.read('recovery-1')).toBeNull()
  })

  test('stores a view into a larger buffer as its own bytes', async () => {
    const store = createIdbRecoveryStore()
    const buffer = new Uint8Array([9, 9, 1, 2, 3, 9])
    await store.write({
      id: 'recovery-1',
      sessionId: 'session-1',
      documentName: 'Agent draft',
      figBytes: buffer.subarray(2, 5)
    })
    const stored = await store.read('recovery-1')
    expect(stored?.figBytes).toEqual(new Uint8Array([1, 2, 3]))
    expect(stored?.figBytes.buffer.byteLength).toBe(3)
  })

  test('memory store owns input and output bytes', async () => {
    const store = createMemoryRecoveryStore()
    const input = new Uint8Array(bytes)
    await store.write({ id: 'one', sessionId: 'session-1', documentName: 'Draft', figBytes: input })
    input[0] = 99

    const first = await store.read('one')
    expect(first?.figBytes[0]).toBe(1)
    if (first) first.figBytes[0] = 88
    expect((await store.read('one'))?.figBytes[0]).toBe(1)
  })

  test.each([
    ['IndexedDB', createIdbRecoveryStore],
    ['memory', createMemoryRecoveryStore]
  ])('a %s store hands a copy to another session and keeps its bytes', async (_, create) => {
    const store = create()
    await store.write({ id: 'one', sessionId: 'crashed', documentName: 'Draft', figBytes: bytes })
    expect(await store.claim('one', 'restoring', 'crashed')).toBe(true)
    expect(await store.claim('one', 'late', 'crashed')).toBe(false)
    expect(await store.claim('gone', 'restoring', 'crashed')).toBe(false)

    expect((await store.list()).map(({ id, sessionId }) => [id, sessionId])).toEqual([
      ['one', 'restoring']
    ])
    expect((await store.read('one'))?.figBytes).toEqual(bytes)
  })
})
