import { describe, expect, spyOn, test } from 'bun:test'

import { resolveCloudConflict } from '@/app/cloud/documents/conflict'
import type { EditorStore } from '@/app/editor/session'
import {
  getOutbox,
  keepBothVersions,
  replaceStoredVersion,
  takeStoredVersion
} from '@/app/storage/sync'
import { deleteStoredDocument } from '@/app/storage/workspace/delete'

import { drainStorageSync as drain } from '#tests/helpers/storage/revisions'
import {
  binding,
  frameNames,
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

describe('resolving a conflict with another window’s save waiting behind it', () => {
  /**
   * The document moved on elsewhere while both windows saved offline: the second window's save
   * conflicts first, and the first window's waits behind it, set aside.
   */
  async function conflictWithSaveBehind() {
    const first = await openWindow()
    const second = await openWindow()
    storage.provider.saveElsewhere(binding.documentId, new Uint8Array([9]))
    setOnline(false)
    const secondWork = await editAndSave(second, 'Second')
    const firstWork = await editAndSave(first, 'First')
    setOnline(true)
    await drain()
    expect(bases()).toEqual(['r1'])
    expect(await storage.store.getMeta(binding.documentId)).toMatchObject({
      syncStatus: 'conflict'
    })
    expect(await queued()).toBe(2)
    return { first, second, secondWork, firstWork }
  }

  test('keeping both moves only the tab whose save the copy holds', async () => {
    const { first, second, secondWork, firstWork } = await conflictWithSaveBehind()

    await resolveCloudConflict(first, 'keep-both', 'Design (copy)')
    // The copy holds the second window's save: the first window stays with its own waiting save.
    expect(first.getStorageBinding()).toBe(binding)
    expect(frameNames(first)).toEqual(['First'])
    await drain()
    const copyId = [...storage.provider.documents.keys()].find((id) => id !== binding.documentId)
    expect([...(storage.provider.documents.get(copyId ?? '')?.bytes ?? [])]).toEqual(secondWork)
    expect(await local()).toEqual(firstWork)
    expect(await storage.store.getMeta(binding.documentId)).toMatchObject({
      syncStatus: 'conflict'
    })

    await resolveCloudConflict(first, 'keep-both', 'Design (first copy)')
    // Now the copy holds the first window's own save, and its tab goes on in it.
    const moved = first.getStorageBinding()
    expect(moved?.documentId).not.toBe(binding.documentId)
    expect(frameNames(first)).toEqual(['First'])
    await editAndSave(first, 'First, in the copy')
    await drain()
    expect(
      await framesIn([...(storage.provider.documents.get(moved?.documentId ?? '')?.bytes ?? [])])
    ).toEqual(['First', 'First, in the copy'])
    expect(second.getStorageBinding()).toBe(binding)
    expect(await keptSaves()).toBe(0)
  })

  test('a save from other content leaves the conflict in front of it to resolve', async () => {
    const first = await openWindow()
    const second = await openWindow()
    storage.provider.saveElsewhere(binding.documentId, new Uint8Array([9]))
    const secondWork = await editAndSave(second, 'Second')
    await drain()
    const firstWork = await editAndSave(first, 'First')
    await drain()

    expect(await storage.store.getMeta(binding.documentId)).toMatchObject({
      syncStatus: 'conflict',
      conflictRevision: 'r2'
    })
    await replaceStoredVersion(binding.documentId)
    await drain()

    expect(bases()).toEqual(['r1', 'r2', 'r1'])
    expect(stored()).toEqual(secondWork)
    expect(await local()).toEqual(firstWork)
    expect(await storage.store.getMeta(binding.documentId)).toMatchObject({
      syncStatus: 'conflict',
      conflictRevision: 'r3'
    })
    expect(await keptSaves()).toBe(0)
  })

  test('taking the stored version keeps a save another window makes while it downloads', async () => {
    const first = await openWindow()
    const second = await openWindow()
    storage.provider.saveElsewhere(binding.documentId, new Uint8Array([9]))
    await editAndSave(second, 'Second')
    await drain()
    expect(await queued()).toBe(1)

    const held = storage.provider.holdNextRead()
    const taking = takeStoredVersion(binding.documentId)
    await held.reached
    const firstWork = await editAndSave(first, 'First')
    held.release()
    await taking
    await drain()

    expect(bases()).toEqual(['r1', 'r1'])
    expect(await local()).toEqual(firstWork)
    expect(await storage.store.getMeta(binding.documentId)).toMatchObject({
      syncStatus: 'conflict'
    })
    expect(await queued()).toBe(1)
    expect(await keptSaves()).toBe(0)
  })

  test('taking the stored version keeps a save made from the conflicting one while it downloads', async () => {
    const window = await openWindow()
    storage.provider.saveElsewhere(binding.documentId, new Uint8Array([9]))
    await editAndSave(window, 'Mine')
    await drain()
    expect(await queued()).toBe(1)

    const held = storage.provider.holdNextRead()
    const taking = takeStoredVersion(binding.documentId)
    await held.reached
    // The window saves on top of the conflicting save, which its new save replaces in the queue.
    setOnline(false)
    const latest = await editAndSave(window, 'Mine, more')
    held.release()
    await taking
    expect(await queued()).toBe(1)
    setOnline(true)
    await drain()

    expect(bases()).toEqual(['r1', 'r1'])
    expect(stored()).toEqual([9])
    expect(await local()).toEqual(latest)
    expect(await storage.store.getMeta(binding.documentId)).toMatchObject({
      syncStatus: 'conflict'
    })
    expect(await queued()).toBe(1)
  })

  /** The bytes of each copy keeping both made beside the document, in the order they were made. */
  const copies = () =>
    [...storage.provider.documents]
      .filter(([id]) => id !== binding.documentId)
      .map(([, document]) => [...document.bytes])

  /** `window` saves on top of what it shows while the next write to the local store is made. */
  function saveDuringNextWrite(window: EditorStore, name: string): () => number[] {
    let work: number[] = []
    const writeCanvas = storage.store.writeCanvas.bind(storage.store)
    spyOn(storage.store, 'writeCanvas').mockImplementationOnce(async (input) => {
      work = await editAndSave(window, name)
      return writeCanvas(input)
    })
    return () => work
  }

  test('keeping both copies the conflicting save when the window saves on it while the copy is written', async () => {
    const window = await openWindow()
    storage.provider.saveElsewhere(binding.documentId, new Uint8Array([9]))
    const mine = await editAndSave(window, 'Mine')
    await drain()

    setOnline(false)
    const latest = saveDuringNextWrite(window, 'Mine, more')
    await resolveCloudConflict(window, 'keep-both', 'Design (mine)')

    // The copy holds the conflicting save; the newer one stays queued, and so does its tab.
    expect(copies()).toEqual([])
    expect(window.getStorageBinding()).toBe(binding)
    expect(await local()).toEqual(latest())
    expect(await storage.store.getMeta(binding.documentId)).toMatchObject({
      syncStatus: 'pending'
    })
    expect(await queued()).toBe(2)
    setOnline(true)
    await drain()

    expect(copies()).toEqual([mine])
    expect(stored()).toEqual([9])
    expect(await storage.store.getMeta(binding.documentId)).toMatchObject({
      syncStatus: 'conflict'
    })

    // Keeping both again copies the newer save, which the tab goes on in.
    await resolveCloudConflict(window, 'keep-both', 'Design (mine, more)')
    await drain()

    expect(copies()).toEqual([mine, latest()])
    expect(window.getStorageBinding()?.documentId).not.toBe(binding.documentId)
    expect(stored()).toEqual([9])
    expect(await storage.store.getMeta(binding.documentId)).toMatchObject({ syncStatus: 'synced' })
    expect(await queued()).toBe(0)
    expect(await keptSaves()).toBe(0)
  })

  test('keeping both copies the conflicting save when the window saves on it while the stored one downloads', async () => {
    const window = await openWindow()
    storage.provider.saveElsewhere(binding.documentId, new Uint8Array([9]))
    const mine = await editAndSave(window, 'Mine')
    await drain()

    setOnline(false)
    const held = storage.provider.holdNextRead()
    const keeping = resolveCloudConflict(window, 'keep-both', 'Design (mine)')
    await held.reached
    const latest = await editAndSave(window, 'Mine, more')
    held.release()
    await keeping

    expect(window.getStorageBinding()).toBe(binding)
    expect(await local()).toEqual(latest)
    expect(await storage.store.getMeta(binding.documentId)).toMatchObject({
      syncStatus: 'pending'
    })
    setOnline(true)
    await drain()

    expect(copies()).toEqual([mine])
    expect(stored()).toEqual([9])
    expect(await storage.store.getMeta(binding.documentId)).toMatchObject({
      syncStatus: 'conflict'
    })
    expect(await queued()).toBe(1)
    expect(await keptSaves()).toBe(0)
  })

  test('keeping both copies the conflicting save when its window saves on it with another window’s waiting', async () => {
    const { first, second, secondWork, firstWork } = await conflictWithSaveBehind()

    setOnline(false)
    const secondMore = saveDuringNextWrite(second, 'Second, more')
    await resolveCloudConflict(second, 'keep-both', 'Design (second window)')
    expect(second.getStorageBinding()).toBe(binding)
    expect(await queued()).toBe(3)
    setOnline(true)
    await drain()

    // The first window's save, waiting behind, conflicts next, then the second window's newer one.
    expect(copies()).toEqual([secondWork])
    expect(await storage.store.getMeta(binding.documentId)).toMatchObject({
      syncStatus: 'conflict'
    })
    await resolveCloudConflict(first, 'keep-both', 'Design (first window)')
    await drain()
    expect(copies()).toEqual([secondWork, firstWork])
    expect(await storage.store.getMeta(binding.documentId)).toMatchObject({
      syncStatus: 'conflict'
    })
    await resolveCloudConflict(second, 'keep-both', 'Design (second window, more)')
    await drain()

    expect(copies()).toEqual([secondWork, firstWork, secondMore()])
    expect(stored()).toEqual([9])
    expect(await queued()).toBe(0)
    expect(await keptSaves()).toBe(0)
  })

  test('keeping both leaves a tab that took the stored version on the original', async () => {
    const first = await openWindow()
    const second = await openWindow()
    const elsewhere = await openWindow()
    await editAndSave(elsewhere, 'Elsewhere')
    await drain()
    setOnline(false)
    await editAndSave(second, 'Second')
    const firstWork = await editAndSave(first, 'First')
    setOnline(true)
    await drain()

    // The second window takes the stored version while the first window's save waits behind.
    await resolveCloudConflict(second, 'use-cloud', 'Design (copy)')
    expect(second.getStorageSaveBase()).toMatchObject({ localRevision: null })
    expect(frameNames(second)).toEqual(['Elsewhere'])
    await drain()
    expect(await storage.store.getMeta(binding.documentId)).toMatchObject({
      syncStatus: 'conflict'
    })

    // Keeping both from it copies the first window's save, which it does not show.
    await resolveCloudConflict(second, 'keep-both', 'Design (first window)')
    await drain()

    expect(copies()).toEqual([firstWork])
    expect(second.getStorageBinding()).toBe(binding)
    expect(frameNames(second)).toEqual(['Elsewhere'])
  })

  test('keeping both leaves the conflict of a save that conflicted while the stored one downloads', async () => {
    const window = await openWindow()
    storage.provider.saveElsewhere(binding.documentId, new Uint8Array([9]))
    const mine = await editAndSave(window, 'Mine')
    await drain()

    const held = storage.provider.holdNextRead()
    const keeping = resolveCloudConflict(window, 'keep-both', 'Design (mine)')
    await held.reached
    // The window saves on the conflicting save, which uploads and conflicts in turn.
    const latest = await editAndSave(window, 'Mine, more')
    await drain()
    held.release()
    await keeping
    await drain()

    expect(copies()).toEqual([mine])
    expect(await storage.store.getMeta(binding.documentId)).toMatchObject({
      syncStatus: 'conflict',
      conflictRevision: 'r2'
    })
    await resolveCloudConflict(window, 'keep-both', 'Design (mine, more)')
    await drain()
    expect(copies()).toEqual([mine, latest])
    expect(await storage.store.getMeta(binding.documentId)).toMatchObject({ syncStatus: 'synced' })
    expect(await queued()).toBe(0)
  })

  test('taking the stored version leaves the conflict of a save that conflicted while it downloads', async () => {
    const window = await openWindow()
    storage.provider.saveElsewhere(binding.documentId, new Uint8Array([9]))
    await editAndSave(window, 'Mine')
    await drain()

    const held = storage.provider.holdNextRead()
    const taking = takeStoredVersion(binding.documentId)
    await held.reached
    await editAndSave(window, 'Mine, more')
    await drain()
    held.release()
    await taking
    await drain()

    expect(await storage.store.getMeta(binding.documentId)).toMatchObject({
      syncStatus: 'conflict',
      conflictRevision: 'r2'
    })
    expect(await queued()).toBe(1)
  })

  /** `window` saves while the next write to the local store is made, and the save uploads. */
  function saveAndUploadDuringNextWrite(window: EditorStore, name: string): () => number[] {
    let work: number[] = []
    const writeCanvas = storage.store.writeCanvas.bind(storage.store)
    spyOn(storage.store, 'writeCanvas').mockImplementationOnce(async (input) => {
      work = await editAndSave(window, name)
      await drain()
      return writeCanvas(input)
    })
    return () => work
  }

  test('taking the stored version leaves the conflict of a save that conflicted while it is written', async () => {
    const first = await openWindow()
    const second = await openWindow()
    storage.provider.saveElsewhere(binding.documentId, new Uint8Array([9]))
    await editAndSave(first, 'First')
    await drain()

    // The second window saves from the revision both opened while the stored one is written.
    saveAndUploadDuringNextWrite(second, 'Second')
    await takeStoredVersion(binding.documentId)
    await drain()

    expect(bases()).toEqual(['r1', 'r1'])
    expect(await storage.store.getMeta(binding.documentId)).toMatchObject({
      syncStatus: 'conflict',
      conflictRevision: 'r2'
    })
    expect(await queued()).toBe(1)
    expect(await keptSaves()).toBe(0)
  })

  test('taking the stored version leaves a save that uploaded while it is written synced', async () => {
    const first = await openWindow()
    const elsewhere = await openWindow()
    await editAndSave(elsewhere, 'Elsewhere')
    await drain()
    const second = await openWindow()
    await editAndSave(first, 'First')
    await drain()

    // The second window saves on the stored revision while it is written, and that uploads.
    const secondWork = saveAndUploadDuringNextWrite(second, 'Second')
    await takeStoredVersion(binding.documentId)
    await drain()

    expect(bases()).toEqual(['r1', 'r1', 'r2'])
    expect(stored()).toEqual(secondWork())
    expect(await local()).toEqual(secondWork())
    expect(await storage.store.getMeta(binding.documentId)).toMatchObject({
      syncStatus: 'synced',
      conflictRevision: null
    })
    expect(await queued()).toBe(0)
    // The first window's save, which the copy held while it was written, is not kept aside.
    expect(await keptSaves()).toBe(0)
  })

  test('keeping both copies the conflicting save, then the waiting one conflicts in turn', async () => {
    const { secondWork, firstWork } = await conflictWithSaveBehind()

    const { id: copyId } = await keepBothVersions(binding.documentId, 'Design (second window)')
    await drain()

    expect([...(storage.provider.documents.get(copyId)?.bytes ?? [])]).toEqual(secondWork)
    expect(stored()).toEqual([9])
    expect(bases()).toEqual(['r1', null, 'r1'])
    expect(await storage.store.getMeta(binding.documentId)).toMatchObject({
      syncStatus: 'conflict'
    })
    expect(await local()).toEqual(firstWork)

    const { id: anotherId } = await keepBothVersions(binding.documentId, 'Design (first window)')
    await drain()

    expect([...(storage.provider.documents.get(anotherId)?.bytes ?? [])]).toEqual(firstWork)
    expect(stored()).toEqual([9])
    expect(await queued()).toBe(0)
    expect(await keptSaves()).toBe(0)
  })

  test('taking the stored version drops only the conflicting save', async () => {
    const { firstWork } = await conflictWithSaveBehind()

    const taken = await takeStoredVersion(binding.documentId)
    expect(taken.base).toEqual({ localRevision: null, remoteRevision: 'r2' })
    expect([...taken.bytes]).toEqual([9])
    await drain()

    expect(bases()).toEqual(['r1', 'r1'])
    expect(await storage.store.getMeta(binding.documentId)).toMatchObject({
      syncStatus: 'conflict'
    })
    expect(await local()).toEqual(firstWork)
    expect(await keptSaves()).toBe(0)

    await takeStoredVersion(binding.documentId)
    await drain()

    expect(stored()).toEqual([9])
    expect(await local()).toEqual([9])
    expect(await storage.store.getMeta(binding.documentId)).toMatchObject({ syncStatus: 'synced' })
    expect(await queued()).toBe(0)
    expect(await keptSaves()).toBe(0)
  })

  test('replacing uploads the conflicting save, and the waiting one conflicts with it', async () => {
    const { secondWork, firstWork } = await conflictWithSaveBehind()

    await replaceStoredVersion(binding.documentId)
    await drain()

    expect(bases()).toEqual(['r1', 'r2', 'r1'])
    expect(await storage.store.getMeta(binding.documentId)).toMatchObject({
      syncStatus: 'conflict',
      conflictRevision: 'r3'
    })
    expect(stored()).toEqual(secondWork)

    await replaceStoredVersion(binding.documentId)
    await drain()

    expect(bases()).toEqual(['r1', 'r2', 'r1', 'r3'])
    expect(stored()).toEqual(firstWork)
    expect(await storage.store.getMeta(binding.documentId)).toMatchObject({ syncStatus: 'synced' })
    expect(await queued()).toBe(0)
    expect(await keptSaves()).toBe(0)
  })
})
