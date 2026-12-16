import 'fake-indexeddb/auto'
import { afterEach, describe, expect, spyOn, test, vi } from 'bun:test'
import { readFileSync } from 'node:fs'

import { repoPath } from '@open-pencil/test-support/paths'

import {
  createMemoryLocalCanvasStore,
  resetLocalCanvasStoreForTests
} from '@/app/storage/local-store'
import { createIdbLocalCanvasStore } from '@/app/storage/local-store/idb'
import { createMemoryOutbox } from '@/app/storage/sync'
import type { PutCanvasInput } from '@/app/storage/sync/engine'
import {
  persistStorageCanvasLocally,
  seedStorageCanvasFromRemote
} from '@/app/storage/sync/persist'
import { queuedSaves, readQueuedSave } from '@/app/storage/sync/queued'

describe('local-first storage persistence', () => {
  test('writes document bytes before enqueueing remote synchronization', async () => {
    const store = createMemoryLocalCanvasStore()
    const observations: string[] = []
    const enqueueCanvas = vi.fn(async (job: PutCanvasInput) => {
      const bytes = await store.readFig(job.canvasId)
      observations.push(`${job.revision}:${bytes?.join(',')}`)
      return job
    })

    const result = await persistStorageCanvasLocally(
      {
        providerId: 's3-compatible',
        canvasId: 'canvas-1',
        name: 'Stored design',
        figBytes: new Uint8Array([1, 2, 3])
      },
      { store, enqueueCanvas }
    )

    expect(result.revision).toBe(1)
    expect(observations).toEqual(['1:1,2,3'])
    expect(await store.getMeta('canvas-1')).toMatchObject({
      name: 'Stored design',
      syncStatus: 'pending',
      providerId: 's3-compatible'
    })
  })

  test('stores the embedded preview with the document', async () => {
    const store = createMemoryLocalCanvasStore()
    const enqueueCanvas = vi.fn(async (job: PutCanvasInput) => job)
    const figBytes = new Uint8Array(readFileSync(repoPath('tests/fixtures/gold-preview.fig')))

    await persistStorageCanvasLocally(
      {
        providerId: 's3-compatible',
        canvasId: 'canvas-preview',
        name: 'Preview design',
        figBytes
      },
      { store, enqueueCanvas }
    )

    const thumbnail = await store.readThumb('canvas-preview')
    expect(thumbnail?.byteLength).toBeGreaterThan(0)
    expect(thumbnail?.subarray(0, 8)).toEqual(
      new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
    )
  })

  test('stores a saved Blob with its preview, read from the ranges it needs', async () => {
    const store = createMemoryLocalCanvasStore()
    const fixture = readFileSync(repoPath('tests/fixtures/gold-preview.fig'))
    const fig = new Blob([fixture])
    const slice = vi.spyOn(fig, 'slice')

    await persistStorageCanvasLocally(
      { providerId: 'cloud', canvasId: 'canvas-blob', name: 'Saved design', figBytes: fig },
      { store, enqueueCanvas: async (job: PutCanvasInput) => job }
    )

    expect(await store.readFig('canvas-blob')).toEqual(new Uint8Array(fixture))
    expect((await store.getMeta('canvas-blob'))?.figSize).toBe(fixture.byteLength)
    expect((await store.readThumb('canvas-blob'))?.subarray(0, 4)).toEqual(
      new Uint8Array([0x89, 0x50, 0x4e, 0x47])
    )
    expect(slice).toHaveBeenCalled()
    expect(slice.mock.calls.every(([start = 0, end = fig.size]) => end - start < fig.size)).toBe(
      true
    )
  })

  test('keeps the preview of a downloaded document', async () => {
    const store = createMemoryLocalCanvasStore()
    resetLocalCanvasStoreForTests(store)
    try {
      await seedStorageCanvasFromRemote({
        providerId: 'cloud',
        canvasId: 'canvas-downloaded',
        name: 'Downloaded design',
        updatedAt: '2026-10-19T00:00:00.000Z',
        figBytes: new Uint8Array(readFileSync(repoPath('tests/fixtures/gold-preview.fig')))
      })
      const thumbnail = await store.readThumb('canvas-downloaded')
      expect(thumbnail?.subarray(0, 8)).toEqual(
        new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
      )
    } finally {
      resetLocalCanvasStoreForTests()
    }
  })
})

describe.each([
  ['memory', createMemoryLocalCanvasStore],
  ['IndexedDB', createIdbLocalCanvasStore]
] as const)('two windows saving over one copy at once (%s)', (_kind, createStore) => {
  const store = createStore()
  const id = `raced-${_kind}`
  // The IndexedDB store's databases are the process's, so the copy and its kept saves go.
  afterEach(() => store.remove(id))

  test('keeps the save that went in while the other window was deciding', async () => {
    const outbox = createMemoryOutbox()
    const dependencies = {
      store,
      outbox,
      enqueueCanvas: (job: PutCanvasInput) => outbox.enqueue({ ...job, type: 'putCanvas' })
    }
    const opened = await store.writeCanvas({
      id,
      providerId: 'openpencil-cloud',
      name: 'Raced',
      figBytes: new Uint8Array([1]),
      remoteRevision: 'r1',
      syncStatus: 'synced'
    })
    const base = { localRevision: opened.revision, remoteRevision: 'r1' }
    const save = (figBytes: Uint8Array) =>
      persistStorageCanvasLocally(
        { providerId: 'openpencil-cloud', canvasId: id, name: 'Raced', figBytes, base },
        dependencies
      )

    // Both windows read the synced copy; the first writes and queues before the second writes.
    const writeCanvas = store.writeCanvas.bind(store)
    spyOn(store, 'writeCanvas').mockImplementationOnce(async (input) => {
      await save(new Uint8Array([2]))
      return writeCanvas(input)
    })
    await save(new Uint8Array([3]))

    const saves = await queuedSaves(outbox, id)
    expect(saves).toHaveLength(2)
    const bytes = await Promise.all(
      saves.map(async (job) => [...((await readQueuedSave(store, id, job.revision))?.fig ?? [])])
    )
    expect(bytes).toEqual([[2], [3]])
  })
})
