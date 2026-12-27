import 'fake-indexeddb/auto'
import { describe, expect, test } from 'bun:test'

import { openDB } from 'idb'

import { expectDefined } from '@open-pencil/test-support/assert'

import { APP_DATABASE_NAMES } from '@/app/storage/idb'
import {
  createMemoryLocalCanvasStore,
  resetLocalCanvasStoreForTests
} from '@/app/storage/local-store'
import { createIdbLocalCanvasStore } from '@/app/storage/local-store/idb'
import { LocalCopyChangedError } from '@/app/storage/local-store/meta'
import type { LocalCanvasStore } from '@/app/storage/local-store/store'

describe('local canvas store (memory)', () => {
  test('writes and reads fig bytes outside localStorage', async () => {
    const store = createMemoryLocalCanvasStore()
    resetLocalCanvasStoreForTests(store)
    const fig = new Uint8Array([1, 2, 3, 4, 5])
    const meta = await store.writeCanvas({
      id: 'c1',
      providerId: 's3-compatible',
      name: 'Demo',
      figBytes: fig
    })
    expect(meta.revision).toBe(1)
    expect(meta.syncStatus).toBe('pending')
    expect(meta.hasFig).toBe(true)

    const read = expectDefined(await store.readFig('c1'))
    expect([...read]).toEqual([1, 2, 3, 4, 5])

    const list = await store.listMetas()
    expect(list.map((m) => m.id)).toEqual(['c1'])
  })

  test('increments revision and hides tombstones from list', async () => {
    const store = createMemoryLocalCanvasStore()
    await store.writeCanvas({
      id: 'c1',
      providerId: 's3-compatible',
      name: 'A',
      figBytes: new Uint8Array([9])
    })
    const second = await store.writeCanvas({
      id: 'c1',
      providerId: 's3-compatible',
      name: 'A2',
      figBytes: new Uint8Array([9, 9])
    })
    expect(second.revision).toBe(2)
    await store.tombstone('c1')
    expect((await store.listMetas(false)).length).toBe(0)
    expect((await store.listMetas(true)).length).toBe(1)
  })

  test('rejects stale revision-conditional metadata updates', async () => {
    const store = createMemoryLocalCanvasStore()
    await store.writeCanvas({
      id: 'conditional',
      providerId: 's3-compatible',
      name: 'Draft',
      figBytes: new Uint8Array([1])
    })

    expect(
      await store.updateMeta('conditional', { syncStatus: 'synced' }, { expectedRevision: 0 })
    ).toBeNull()
    expect((await store.getMeta('conditional'))?.syncStatus).toBe('pending')
  })

  test('upsertIndexMeta does not require fig body', async () => {
    const store = createMemoryLocalCanvasStore()
    const meta = await store.upsertIndexMeta({
      id: 'remote-1',
      providerId: 's3-compatible',
      name: 'From bucket',
      updatedAt: '2026-01-01T00:00:00.000Z',
      syncStatus: 'synced',
      lastSyncedAt: '2026-01-01T00:00:00.000Z',
      lastSyncError: null,
      hasFig: false
    })
    expect(meta.hasFig).toBe(false)
    expect(await store.readFig('remote-1')).toBeNull()
  })
})

describe('local canvas store (IndexedDB)', () => {
  test('serializes concurrent writes into distinct revisions', async () => {
    const store = createIdbLocalCanvasStore()
    const id = `concurrent-${crypto.randomUUID()}`
    const writes = await Promise.all([
      store.writeCanvas({
        id,
        providerId: 's3-compatible',
        name: 'First',
        figBytes: new Uint8Array([1])
      }),
      store.writeCanvas({
        id,
        providerId: 's3-compatible',
        name: 'Second',
        figBytes: new Uint8Array([2])
      })
    ])

    expect(writes.map((meta) => meta.revision).sort()).toEqual([1, 2])
    expect((await store.getMeta(id))?.revision).toBe(2)
  })

  test('keeps a revision’s cover and statuses beside the thumbnail without mixing them up', async () => {
    const store = createIdbLocalCanvasStore()
    const id = `extras-${crypto.randomUUID()}`
    const statuses = [{ id: '1:2', name: 'Card', status: { id: 'ready-for-dev', name: 'Ready' } }]
    const written = await store.writeCanvas({
      id,
      providerId: 'openpencil-cloud',
      name: 'Extras',
      figBytes: new Uint8Array([1]),
      thumbBytes: new Uint8Array([3]),
      coverBytes: new Uint8Array([7]),
      statuses
    })

    expect([...expectDefined(await store.readThumb(id))]).toEqual([3])
    const extras = await store.readRevisionExtras(id, written.revision)
    expect([...expectDefined(extras.cover)]).toEqual([7])
    expect(extras.statuses).toEqual(statuses)

    await store.remove(id)
    expect(await store.readRevisionExtras(id, written.revision)).toEqual({ cover: null })
  })

  test('sends and sets aside the cover the 0.19 release kept for a save it left queued', async () => {
    const store = createIdbLocalCanvasStore()
    const id = `earlier-${crypto.randomUUID()}`
    const written = await store.writeCanvas({
      id,
      providerId: 'openpencil-cloud',
      name: 'Earlier',
      figBytes: new Uint8Array([1])
    })
    const covers = await openDB(APP_DATABASE_NAMES.localCanvasCovers, 1, {
      upgrade: (database) => void database.createObjectStore('cover')
    })
    await covers.put('cover', { revision: written.revision, bytes: new Uint8Array([7]) }, id)
    covers.close()

    expect([
      ...expectDefined((await store.readRevisionExtras(id, written.revision)).cover)
    ]).toEqual([7])
    expect(await store.keepSave(id, written.revision)).toBe(true)
    const kept = expectDefined(await store.readKeptSave(id, written.revision))
    expect([...expectDefined(kept.cover)]).toEqual([7])
    await store.remove(id)
  })
})

describe.each([
  ['memory', createMemoryLocalCanvasStore],
  ['IndexedDB', createIdbLocalCanvasStore]
] as const)('local canvas revision extras (%s)', (_kind, createStore) => {
  const readCover = async (store: LocalCanvasStore, revision: number) =>
    (await store.readRevisionExtras('covered', revision)).cover

  test('keeps the cover a write drew for its revision until a write without one', async () => {
    const store = createStore()
    const write = (coverBytes?: Uint8Array) =>
      store.writeCanvas({
        id: 'covered',
        providerId: 'openpencil-cloud',
        name: 'Covered',
        figBytes: new Uint8Array([1]),
        coverBytes
      })

    const first = await write(new Uint8Array([7, 7]))
    expect([...expectDefined(await readCover(store, first.revision))]).toEqual([7, 7])
    // Another revision's file never goes up with this cover.
    expect(await readCover(store, first.revision + 1)).toBeNull()
    // A later file without a cover must not go up with the earlier file's.
    const second = await write()
    expect(await readCover(store, second.revision)).toBeNull()

    const third = await write(new Uint8Array([8]))
    await store.remove('covered')
    expect(await readCover(store, third.revision)).toBeNull()
  })

  test('keeps the statuses a write listed for its revision, with or without a cover', async () => {
    const store = createStore()
    const statuses = [{ id: '1:2', name: 'Card', status: { id: 'ready-for-dev', name: 'Ready' } }]
    const write = (options: { coverBytes?: Uint8Array; statuses?: typeof statuses }) =>
      store.writeCanvas({
        id: 'covered',
        providerId: 'openpencil-cloud',
        name: 'Covered',
        figBytes: new Uint8Array([1]),
        ...options
      })

    const first = await write({ statuses })
    expect(await store.readRevisionExtras('covered', first.revision)).toEqual({
      cover: null,
      statuses
    })
    expect((await store.readRevisionExtras('covered', first.revision + 1)).statuses).toBeUndefined()

    const second = await write({ coverBytes: new Uint8Array([7]), statuses: [] })
    const extras = await store.readRevisionExtras('covered', second.revision)
    expect(extras.statuses).toEqual([])
    expect([...expectDefined(extras.cover)]).toEqual([7])

    // A write that could not list them sends none, not the earlier revision's.
    const third = await write({ coverBytes: new Uint8Array([8]) })
    expect((await store.readRevisionExtras('covered', third.revision)).statuses).toBeUndefined()
  })
})

describe.each([
  ['memory', createMemoryLocalCanvasStore],
  ['IndexedDB', createIdbLocalCanvasStore]
] as const)('local canvas kept saves (%s)', (_kind, createStore) => {
  test('sets a revision’s file and cover aside until dropped, and only while the copy holds it', async () => {
    const store = createStore()
    const write = (figBytes: Uint8Array, coverBytes?: Uint8Array) =>
      store.writeCanvas({
        id: 'kept',
        providerId: 'openpencil-cloud',
        name: 'Kept',
        figBytes,
        coverBytes
      })

    const first = await write(new Uint8Array([1]), new Uint8Array([7]))
    expect(await store.keepSave('kept', first.revision + 1)).toBe(false)
    expect(await store.keepSave('kept', first.revision)).toBe(true)
    const second = await write(new Uint8Array([2]))
    expect(await store.keepSave('kept', second.revision)).toBe(true)

    const kept = expectDefined(await store.readKeptSave('kept', first.revision))
    expect([...kept.fig]).toEqual([1])
    expect([...expectDefined(kept.cover)]).toEqual([7])
    expect((await store.readKeptSave('kept', second.revision))?.cover).toBeNull()
    expect(await store.listKeptSaves()).toHaveLength(2)

    await store.dropKeptSaves('kept', first.revision)
    expect(await store.readKeptSave('kept', first.revision)).toBeNull()
    expect(await store.listKeptSaves()).toEqual([{ id: 'kept', revision: second.revision }])
    await store.remove('kept')
    expect(await store.listKeptSaves()).toEqual([])
  })

  test('sets the statuses a revision listed aside with its file', async () => {
    const store = createStore()
    const statuses = [{ id: '1:2', name: 'Card', status: { id: 'ready-for-dev', name: 'Ready' } }]
    const write = (options: { statuses?: typeof statuses }) =>
      store.writeCanvas({
        id: 'kept',
        providerId: 'openpencil-cloud',
        name: 'Kept',
        figBytes: new Uint8Array([1]),
        ...options
      })

    const listed = await write({ statuses })
    expect(await store.keepSave('kept', listed.revision)).toBe(true)
    const unlisted = await write({})
    expect(await store.keepSave('kept', unlisted.revision)).toBe(true)

    expect(await store.readKeptSave('kept', listed.revision)).toMatchObject({
      cover: null,
      statuses
    })
    expect((await store.readKeptSave('kept', unlisted.revision))?.statuses).toBeUndefined()
  })
})

describe.each([
  ['memory', createMemoryLocalCanvasStore],
  ['IndexedDB', createIdbLocalCanvasStore]
] as const)('local canvas conditional writes (%s)', (_kind, createStore) => {
  test('never stores a file handed over as a Blob over a write that landed meanwhile', async () => {
    const store = createStore()
    const write = (figBytes: Uint8Array | Blob, ifRevision?: number) =>
      store.writeCanvas({
        id: 'raced',
        providerId: 'openpencil-cloud',
        name: 'Raced',
        figBytes,
        ifRevision
      })
    const opened = await write(new Uint8Array([1]))

    // A write over the opened revision, whose file is read from a Blob, and another write at once.
    const [conditional, other] = await Promise.allSettled([
      write(new Blob([new Uint8Array([2])]), opened.revision),
      write(new Uint8Array([3]))
    ])

    // Whichever went first, the other write is the copy now; the conditional one went in before it
    // or was refused.
    if (other.status === 'rejected') throw other.reason
    expect(await store.getMeta('raced')).toMatchObject({ revision: other.value.revision })
    expect([...expectDefined(await store.readFig('raced'))]).toEqual([3])
    expect(
      conditional.status === 'fulfilled'
        ? conditional.value.revision < other.value.revision
        : conditional.reason instanceof LocalCopyChangedError
    ).toBe(true)
  })
})
