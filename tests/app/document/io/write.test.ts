import { afterEach, beforeEach, describe, expect, test } from 'bun:test'

import { createDeferred } from '@open-pencil/std/async'

import { createDocumentWriter } from '@/app/document/io/write'
import type { StorageDocumentBinding, StorageLocation } from '@/app/integrations/storage'
import type { LocalCanvasStore } from '@/app/storage/local-store'
import { readStorageConflict } from '@/app/storage/sync'
import type { StorageSaveBase } from '@/app/storage/sync'

import {
  drainStorageSync as drain,
  installRevisionedStorage,
  resetRevisionedStorage,
  type RevisionedProvider
} from '#tests/helpers/storage/revisions'
import { restoreOnline, setOnline } from '#tests/helpers/storage/windows'

const location: StorageLocation = { providerId: 'test-provider' }
const binding: StorageDocumentBinding = { ...location, documentId: 'canvas-1' }

let store: LocalCanvasStore
let provider: RevisionedProvider

beforeEach(() => {
  ;({ store, provider } = installRevisionedStorage(location))
})

afterEach(() => {
  restoreOnline()
  resetRevisionedStorage()
})

/** A `.fig` stream whose bytes arrive once `finish` is called, as a large save's do. */
function slowStream(bytes: number[]) {
  const finished = createDeferred<undefined>()
  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      await finished.promise
      controller.enqueue(new Uint8Array(bytes))
      controller.close()
    }
  })
  return { stream, finish: () => finished.resolve(undefined) }
}

/**
 * A tab's writer for the stored document, with the tab's save base in `tab.base` and, when it
 * moved elsewhere, its storage binding in `tab.binding`; `onWriteSuccess` runs after each write.
 */
function tabWriter(
  tab: { base: StorageSaveBase | null; binding?: StorageDocumentBinding | null },
  onWriteSuccess?: () => Promise<void>
) {
  return createDocumentWriter({
    state: { documentName: 'Design' },
    getFilePath: () => null,
    getFileHandle: () => null,
    getStorageBinding: () => (tab.binding === undefined ? binding : tab.binding),
    getStorageSaveBase: () => tab.base,
    setStorageSaveBase: (base) => {
      tab.base = base
    },
    getDocumentKeeper: () => null,
    getDownloadName: () => null,
    setSavedVersion: () => undefined,
    setLastWriteTime: () => undefined,
    onWriteSuccess
  })
}

describe('a storage save', () => {
  test('builds on what its content came from when the tab reloads while it is written', async () => {
    provider.saveElsewhere(binding.documentId, new Uint8Array([1]))
    const opened = await store.writeCanvas({
      ...location,
      id: binding.documentId,
      name: 'Design',
      figBytes: new Uint8Array([1]),
      remoteRevision: 'r1',
      syncStatus: 'synced'
    })
    const tab = {
      base: { localRevision: opened.revision, remoteRevision: 'r1' } as StorageSaveBase | null
    }
    const write = tabWriter(tab)

    const { stream, finish } = slowStream([1, 2])
    const writing = write(stream, 1)
    // The tab takes the newer stored version while the earlier content is still being written.
    provider.saveElsewhere(binding.documentId, new Uint8Array([9]))
    const reloaded: StorageSaveBase = { localRevision: null, remoteRevision: 'r2' }
    tab.base = reloaded
    finish()
    expect(await writing).toBe(true)
    await drain()

    expect(provider.writes.map((written) => written.base)).toEqual(['r1'])
    expect([...(provider.documents.get(binding.documentId)?.bytes ?? [])]).toEqual([9])
    expect(tab.base).toBe(reloaded)
  })

  test('builds saves asked for while an earlier one is written on that one', async () => {
    provider.saveElsewhere(binding.documentId, new Uint8Array([1]))
    const opened = await store.writeCanvas({
      ...location,
      id: binding.documentId,
      name: 'Design',
      figBytes: new Uint8Array([1]),
      remoteRevision: 'r1',
      syncStatus: 'synced'
    })
    const tab = {
      base: { localRevision: opened.revision, remoteRevision: 'r1' } as StorageSaveBase | null
    }
    const write = tabWriter(tab)

    const first = slowStream([1, 2])
    const writingFirst = write(first.stream, 1)
    const writingSecond = write(readyStream([1, 2, 3]), 2)
    first.finish()
    await writingFirst
    await writingSecond
    await drain()

    // However the uploads interleave, the second builds on the first: nothing conflicts.
    expect([...(provider.documents.get(binding.documentId)?.bytes ?? [])]).toEqual([1, 2, 3])
    expect(await store.getMeta(binding.documentId)).toMatchObject({ syncStatus: 'synced' })
    expect(tab.base).toMatchObject({ localRevision: opened.revision + 2 })
  })

  test('builds a save asked for after one finished on the save still being written', async () => {
    provider.saveElsewhere(binding.documentId, new Uint8Array([1]))
    const opened = await store.writeCanvas({
      ...location,
      id: binding.documentId,
      name: 'Design',
      figBytes: new Uint8Array([1]),
      remoteRevision: 'r1',
      syncStatus: 'synced'
    })
    const tab = {
      base: { localRevision: opened.revision, remoteRevision: 'r1' } as StorageSaveBase | null
    }
    const write = tabWriter(tab)

    setOnline(false)
    const first = slowStream([1, 2])
    const second = slowStream([1, 2, 3])
    const writingFirst = write(first.stream, 1)
    const writingSecond = write(second.stream, 2)
    first.finish()
    await writingFirst
    // Asked for once the first save is written, while the second still is.
    const writingThird = write(readyStream([1, 2, 3, 4]), 3)
    second.finish()
    await writingSecond
    await writingThird
    setOnline(true)
    await drain()

    expect(provider.writes.map((written) => written.base)).toEqual(['r1'])
    expect([...(provider.documents.get(binding.documentId)?.bytes ?? [])]).toEqual([1, 2, 3, 4])
    expect(await store.getMeta(binding.documentId)).toMatchObject({ syncStatus: 'synced' })
    expect(tab.base).toMatchObject({ localRevision: opened.revision + 3 })
  })

  test('keeps the base it was asked for with when the tab saves elsewhere before it is written', async () => {
    provider.saveElsewhere(binding.documentId, new Uint8Array([1]))
    const opened = await store.writeCanvas({
      ...location,
      id: binding.documentId,
      name: 'Design',
      figBytes: new Uint8Array([1]),
      remoteRevision: 'r1',
      syncStatus: 'synced'
    })
    const tab: { base: StorageSaveBase | null; binding?: StorageDocumentBinding | null } = {
      base: { localRevision: opened.revision, remoteRevision: 'r1' }
    }
    let savedElsewhere = false
    const write = tabWriter(tab, async () => {
      if (savedElsewhere) return
      savedElsewhere = true
      // Once the first save is written, the tab is saved as a file, and another window that
      // opened that save adds to it and uploads.
      const other = { base: tab.base }
      tab.binding = null
      await drain()
      expect(await tabWriter(other)(readyStream([1, 2, 9]), 1)).toBe(true)
      await drain()
    })

    const first = slowStream([1, 2])
    const writingFirst = write(first.stream, 1)
    const writingSecond = write(readyStream([1, 2, 3]), 2)
    first.finish()
    await writingFirst
    await writingSecond
    await drain()

    // The second save was made from the first, not from the other window's: it conflicts.
    expect([...(provider.documents.get(binding.documentId)?.bytes ?? [])]).toEqual([1, 2, 9])
    expect(await readStorageConflict(binding.documentId)).not.toBeNull()
  })
})

/** A `.fig` stream whose bytes are there at once. */
function readyStream(bytes: number[]) {
  return new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(new Uint8Array(bytes))
      controller.close()
    }
  })
}
