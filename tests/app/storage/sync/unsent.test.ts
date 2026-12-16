import { describe, expect, spyOn, test } from 'bun:test'

import {
  adoptStoredVersion,
  getOutbox,
  replaceStoredVersion,
  takeStoredVersion
} from '@/app/storage/sync'
import { deleteStoredDocument } from '@/app/storage/workspace/delete'

import { drainStorageSync as drain, offeredConflict } from '#tests/helpers/storage/revisions'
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

// Gaps the document-wide status and clean-ups leave, recorded until the maintainer decides.
describe('another window’s save behind a conflict', () => {
  /**
   * A revision is stored elsewhere; the second window's save conflicts with it, and the first
   * window's save, made from other content, waits behind it.
   */
  async function conflictWithSaveBehind() {
    const first = await openWindow()
    const second = await openWindow()
    storage.provider.saveElsewhere(binding.documentId, new Uint8Array([9]))
    setOnline(false)
    await editAndSave(second, 'Second')
    const firstWork = await editAndSave(first, 'First')
    setOnline(true)
    await drain()
    return { first, second, firstWork }
  }

  test.failing(
    'keeps its conflict when it conflicts while replacing writes the state',
    async () => {
      await conflictWithSaveBehind()
      const offered = await offeredConflict(binding.documentId)
      const updateMeta = storage.store.updateMeta.bind(storage.store)
      // Another window takes the stored version, and the save behind uploads and conflicts.
      spyOn(storage.store, 'updateMeta').mockImplementationOnce(async (...args) => {
        await takeStoredVersion(binding.documentId, offered)
        await drain()
        return updateMeta(...args)
      })
      await replaceStoredVersion(binding.documentId, offered)
      await drain()

      expect(await storage.store.getMeta(binding.documentId)).toMatchObject({
        syncStatus: 'conflict'
      })
    }
  )

  test.failing('stays queued when the document is restored to a version', async () => {
    await conflictWithSaveBehind()
    await adoptStoredVersion(binding.documentId)
    expect(await queued()).toBeGreaterThan(0)
  })
})

describe('a save made while an earlier one conflicts', () => {
  test.failing('leaves the conflict the earlier save met while it was written', async () => {
    const first = await openWindow()
    const second = await openWindow()
    storage.provider.saveElsewhere(binding.documentId, new Uint8Array([9]))
    setOnline(false)
    await editAndSave(second, 'Second')
    // The second window's save uploads and conflicts after the first one read the queue.
    const writeCanvas = storage.store.writeCanvas.bind(storage.store)
    spyOn(storage.store, 'writeCanvas').mockImplementationOnce(async (input) => {
      setOnline(true)
      await drain()
      return writeCanvas(input)
    })
    await editAndSave(first, 'First')
    await drain()

    expect(await queued()).toBe(2)
    expect(await storage.store.getMeta(binding.documentId)).toMatchObject({
      syncStatus: 'conflict'
    })
  })
})
