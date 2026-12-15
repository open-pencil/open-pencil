import { describe, expect, spyOn, test } from 'bun:test'

import { getOutbox } from '@/app/storage/sync'
import { deleteStoredDocument } from '@/app/storage/workspace/delete'

import { drainStorageSync as drain } from '#tests/helpers/storage/revisions'
import {
  binding,
  framesIn,
  location,
  setOnline,
  useStorageWindows
} from '#tests/helpers/storage/windows'

const storage = useStorageWindows()
const { openWindow, editAndSave, stored, local, keptSaves, queued, bases } = storage

describe('saves from two windows that have not uploaded yet', () => {
  /** Both windows open the document, then save offline: the second window first, then the first. */
  async function saveOfflineInTurn() {
    const first = await openWindow()
    const second = await openWindow()
    setOnline(false)
    const secondWork = await editAndSave(second, 'Second')
    const firstWork = await editAndSave(first, 'First')
    return { first, second, secondWork, firstWork }
  }

  test('both upload in the order they were made, and the later one conflicts', async () => {
    const { secondWork, firstWork } = await saveOfflineInTurn()
    expect(await keptSaves()).toBe(1)
    expect(await queued()).toBe(2)

    setOnline(true)
    await drain()

    expect(bases()).toEqual(['r1', 'r1'])
    expect(stored()).toEqual(secondWork)
    expect(await local()).toEqual(firstWork)
    expect(await storage.store.getMeta(binding.documentId)).toMatchObject({
      syncStatus: 'conflict',
      conflictRevision: 'r2'
    })
    expect(await keptSaves()).toBe(0)
  })

  test('a save made from a set-aside save replaces it, and the other window’s uploads first', async () => {
    const { second, firstWork } = await saveOfflineInTurn()
    const secondMore = await editAndSave(second, 'Second, more')
    expect(await keptSaves()).toBe(1)
    expect(await queued()).toBe(2)

    setOnline(true)
    await drain()

    expect(bases()).toEqual(['r1', 'r1'])
    expect(stored()).toEqual(firstWork)
    expect(await local()).toEqual(secondMore)
    expect(await framesIn(secondMore)).toEqual(['Second', 'Second, more'])
    expect(await storage.store.getMeta(binding.documentId)).toMatchObject({
      syncStatus: 'conflict'
    })
    expect(await keptSaves()).toBe(0)
  })

  test('one window’s saves made offline still collapse to one upload and keep nothing aside', async () => {
    const window = await openWindow()
    setOnline(false)
    await editAndSave(window, 'One')
    await editAndSave(window, 'Two')
    const latest = await editAndSave(window, 'Three')
    expect(await keptSaves()).toBe(0)
    expect(await queued()).toBe(1)

    setOnline(true)
    await drain()

    expect(bases()).toEqual(['r1'])
    expect(stored()).toEqual(latest)
    expect(await keptSaves()).toBe(0)
  })

  test('upload after a restart, and a save kept for a job that is gone is dropped', async () => {
    const { secondWork, firstWork } = await saveOfflineInTurn()
    // Another document's save, kept aside and uploaded, whose cleanup a crash cut short.
    await storage.store.writeCanvas({
      ...location,
      id: 'canvas-2',
      name: 'Other',
      figBytes: new Uint8Array([4])
    })
    await storage.store.keepSave('canvas-2', 1)
    await storage.store.updateMeta('canvas-2', { syncedRevision: 1, syncedRemoteRevision: 'r9' })
    storage.closeWindows()

    setOnline(true)
    await drain()

    expect(bases()).toEqual(['r1', 'r1'])
    expect(stored()).toEqual(secondWork)
    expect(await local()).toEqual(firstWork)
    expect(await keptSaves()).toBe(0)
  })

  test('a save set aside while the queue is being checked stays to upload', async () => {
    const first = await openWindow()
    const second = await openWindow()
    let secondWork: number[] = []
    const listKept = storage.store.listKeptSaves.bind(storage.store)
    // Both windows save after the sync engine read the queue, before it reads the kept saves.
    spyOn(storage.store, 'listKeptSaves').mockImplementationOnce(async () => {
      secondWork = await editAndSave(second, 'Second')
      await editAndSave(first, 'First')
      return listKept()
    })

    await drain()

    expect(bases()).toEqual(['r1', 'r1'])
    expect(stored()).toEqual(secondWork)
    expect(await storage.store.getMeta(binding.documentId)).toMatchObject({
      syncStatus: 'conflict'
    })
    expect(await keptSaves()).toBe(0)
  })

  test('a save not queued yet stays when another window’s later save uploads first', async () => {
    const first = await openWindow()
    const second = await openWindow()
    let secondWork: number[] = []
    const outbox = getOutbox()
    const enqueue = outbox.enqueue.bind(outbox)
    // The first window's save is in the copy but not queued when the second window saves, which
    // sets it aside, and uploads.
    spyOn(outbox, 'enqueue').mockImplementationOnce(async (job) => {
      secondWork = await editAndSave(second, 'Second')
      await drain()
      return enqueue(job)
    })
    await editAndSave(first, 'First')
    await drain()

    expect(bases()).toEqual(['r1', 'r1'])
    expect(stored()).toEqual(secondWork)
    expect(await storage.store.getMeta(binding.documentId)).toMatchObject({
      syncStatus: 'conflict'
    })
    expect(await keptSaves()).toBe(1)
  })

  test('deleting the document drops its queued saves and what was kept of them', async () => {
    await saveOfflineInTurn()
    await deleteStoredDocument({ id: binding.documentId, name: 'Design', updatedAt: '' }, location)

    setOnline(true)
    await drain()

    expect(storage.provider.documents.has(binding.documentId)).toBe(false)
    expect(storage.provider.writes).toEqual([])
    expect(await queued()).toBe(0)
    expect(await keptSaves()).toBe(0)
  })
})
