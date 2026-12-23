import { afterEach, describe, expect, jest, spyOn, test } from 'bun:test'

import { isEqual } from 'es-toolkit'

import {
  adoptStoredVersion,
  dropCanvasSaves,
  getOutbox,
  kickSyncEngine,
  readStorageConflict,
  replaceStoredVersion,
  StorageConflictChangedError,
  takeStoredVersion
} from '@/app/storage/sync'
import { deleteStoredDocument } from '@/app/storage/workspace/delete'

import {
  drainStorageSync as drain,
  duringNextStateWrite,
  offeredConflict
} from '#tests/helpers/storage/revisions'
import {
  binding,
  framesIn,
  location,
  setOnline,
  useStorageWindows
} from '#tests/helpers/storage/windows'

const storage = useStorageWindows()
const { openWindow, editAndSave, stored, local, keptSaves, queued, bases, conflict } = storage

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
    expect(await readStorageConflict(binding.documentId)).toMatchObject({ conflictRevision: 'r2' })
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
    expect(await readStorageConflict(binding.documentId)).not.toBeNull()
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
    expect(await readStorageConflict(binding.documentId)).not.toBeNull()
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
    expect(await readStorageConflict(binding.documentId)).not.toBeNull()
    expect(await keptSaves()).toBe(1)
  })

  test('a save queued late and replaced with records its upload, and the next save builds on it', async () => {
    const first = await openWindow()
    const second = await openWindow()
    const outbox = getOutbox()
    const enqueue = outbox.enqueue.bind(outbox)
    // As above: the second window's later save uploads before the first window's is queued.
    spyOn(outbox, 'enqueue').mockImplementationOnce(async (job) => {
      await editAndSave(second, 'Second')
      await drain()
      return enqueue(job)
    })
    await editAndSave(first, 'First')
    await drain()
    // The person replaces the newer version with the first window's save, which uploads.
    await replaceStoredVersion(binding.documentId, await offeredConflict(binding.documentId))
    await drain()

    await editAndSave(first, 'Again')
    await drain()

    expect(await conflict()).toBeNull()
    expect(await framesIn(stored())).toEqual(['First', 'Again'])
  })

  test('on a provider without revisions, an older save queued late does not replace a newer upload', async () => {
    // The provider stores every write as it comes and names no revision, as S3 does.
    const put = storage.provider.adapter.putDocument.bind(storage.provider.adapter)
    spyOn(storage.provider.adapter, 'putDocument').mockImplementation(
      async (id, bytes, metadata, progress, options) => {
        const current = storage.provider.documents.get(id)?.revision ?? null
        await put(id, bytes, metadata, progress, { ...options, baseRevision: current })
        return { revision: null }
      }
    )
    const first = await openWindow()
    const second = await openWindow()
    let secondWork: number[] = []
    const outbox = getOutbox()
    const enqueue = outbox.enqueue.bind(outbox)
    // As above: the second window's later save uploads before the first window's is queued.
    spyOn(outbox, 'enqueue').mockImplementationOnce(async (job) => {
      secondWork = await editAndSave(second, 'Second')
      await drain()
      return enqueue(job)
    })
    await editAndSave(first, 'First')
    await drain()

    expect(stored()).toEqual(secondWork)
    expect(await local()).toEqual(secondWork)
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

  test('keeps its conflict when it conflicts while replacing writes the state', async () => {
    await conflictWithSaveBehind()
    const offered = await offeredConflict(binding.documentId)
    // Another window takes the stored version, and the save behind uploads and conflicts.
    duringNextStateWrite(storage.store, async () => {
      await takeStoredVersion(binding.documentId, offered)
      await drain()
    })
    // The conflict it was offered for is gone, so replacing refuses.
    await expect(replaceStoredVersion(binding.documentId, offered)).rejects.toBeInstanceOf(
      StorageConflictChangedError
    )
    await drain()

    expect(await conflict()).toMatchObject({ conflictRevision: 'r2' })
    expect(await conflict()).not.toEqual(offered)
  })

  test('keeps its conflict when it conflicts while taking the stored version writes the state', async () => {
    const { firstWork } = await conflictWithSaveBehind()
    const offered = await offeredConflict(binding.documentId)
    // Once the conflicting save is gone, the save behind uploads and conflicts.
    duringNextStateWrite(storage.store, () => drain())
    await takeStoredVersion(binding.documentId, offered)
    await drain()

    expect(await conflict()).toMatchObject({ conflictRevision: 'r2' })
    expect(await local()).toEqual(firstWork)
  })

  test('stays queued when the document is restored to a version', async () => {
    const { firstWork } = await conflictWithSaveBehind()
    // A room that saved none of them restores the document.
    await adoptStoredVersion(binding.documentId, new Set())
    await drain()

    expect(await queued()).toBe(2)
    expect(await local()).toEqual(firstWork)
    expect(await conflict()).not.toBeNull()
  })

  test('only the room’s own saves are dropped when the room restores the document', async () => {
    const window = await openWindow()
    storage.provider.saveElsewhere(binding.documentId, new Uint8Array([9]))
    setOnline(false)
    await editAndSave(window, 'Room')
    const roomSave = window.getStorageSaveBase()?.localRevision
    if (roomSave == null) throw new Error('Expected the room’s save')

    const restored = await adoptStoredVersion(binding.documentId, new Set([roomSave]))
    setOnline(true)
    await drain()

    expect([...restored.bytes]).toEqual([9])
    expect(await local()).toEqual([9])
    expect(await queued()).toBe(0)
    expect(await storage.store.getMeta(binding.documentId)).toMatchObject({ syncStatus: 'synced' })
  })

  test('the room’s save in the copy gives way to the restore, and the save behind it stays', async () => {
    const outside = await openWindow()
    const room = await openWindow()
    setOnline(false)
    await editAndSave(outside, 'Outside')
    const outsideSave = outside.getStorageSaveBase()?.localRevision
    // The room's save takes the copy, and sets the outside save aside to upload in turn.
    await editAndSave(room, 'Room')
    const roomSave = room.getStorageSaveBase()?.localRevision
    if (roomSave == null) throw new Error('Expected the room’s save')
    storage.provider.saveElsewhere(binding.documentId, new Uint8Array([9]))

    const restored = await adoptStoredVersion(binding.documentId, new Set([roomSave]))
    expect(restored.base.localRevision).not.toBeNull()
    expect(await local()).toEqual([9])
    setOnline(true)
    await drain()

    // The outside save conflicts with the restore, and the person can take the stored version.
    const offered = await offeredConflict(binding.documentId)
    expect(offered.revision).toBe(outsideSave ?? -1)
    await takeStoredVersion(binding.documentId, offered)
    await drain()

    expect(await queued()).toBe(0)
    expect(await local()).toEqual([9])
    expect(stored()).toEqual([9])
  })
})

describe('a restore over a room’s save while another window’s save on the restored version waits', () => {
  test('leaves the copy as the server holds it once that save uploads during the restore', async () => {
    const room = await openWindow()
    // The document is restored elsewhere, and another window opens the restored version.
    storage.provider.saveElsewhere(binding.documentId, new Uint8Array(stored()))
    const outside = await openWindow()
    setOnline(false)
    await editAndSave(outside, 'Outside')
    // The room's save, made on the revision before the restore, sets the other window's aside.
    await editAndSave(room, 'Room')
    const roomSave = room.getStorageSaveBase()?.localRevision
    if (roomSave == null) throw new Error('Expected the room’s save')
    setOnline(true)
    const write = storage.provider.holdNextWrite()
    void kickSyncEngine()
    await write.reached
    // The other window's save uploads once the restore has downloaded the restored version.
    const dropKeptSaves = storage.store.dropKeptSaves.bind(storage.store)
    spyOn(storage.store, 'dropKeptSaves').mockImplementationOnce(async (...args) => {
      write.release()
      await drain()
      return dropKeptSaves(...args)
    })

    await adoptStoredVersion(binding.documentId, new Set([roomSave]))
    await drain()

    expect(await local()).toEqual(stored())
    expect(await storage.store.getMeta(binding.documentId)).toMatchObject({
      syncedRemoteRevision: storage.provider.documents.get(binding.documentId)?.revision
    })
  })
})

describe('another window’s save behind a room’s conflicting save', () => {
  afterEach(() => jest.useRealTimers())

  test('uploads once the room drops its save, with no other wake for the queue', async () => {
    const room = await openWindow()
    const outside = await openWindow()
    storage.provider.saveElsewhere(binding.documentId, new Uint8Array([9]))
    setOnline(false)
    await editAndSave(room, 'Room')
    const roomSave = room.getStorageSaveBase()?.localRevision
    if (roomSave == null) throw new Error('Expected the room’s save')
    await editAndSave(outside, 'Outside')
    jest.useFakeTimers()
    try {
      setOnline(true)
      await drain()
      expect(await conflict()).toMatchObject({ revision: roomSave })
      // The engine's wakes have passed, finding only the conflict waiting for the person.
      jest.clearAllTimers()
      const write = storage.provider.holdNextWrite()

      await dropCanvasSaves(binding.documentId, new Set([roomSave]))
      await write.reached
      jest.useRealTimers()
      write.release()
      await drain()
    } finally {
      jest.useRealTimers()
    }

    expect(await conflict()).toMatchObject({
      revision: outside.getStorageSaveBase()?.localRevision
    })
  })
})

describe('a save made while an earlier one conflicts', () => {
  test('leaves the conflict the earlier save met while it was written', async () => {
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
    expect(await conflict()).toMatchObject({ conflictRevision: 'r2' })
  })

  test('leaves the conflict an earlier save meets while it is saved', async () => {
    const first = await openWindow()
    const second = await openWindow()
    storage.provider.saveElsewhere(binding.documentId, new Uint8Array([9]))
    setOnline(false)
    await editAndSave(second, 'Second')
    setOnline(true)
    // The first window saves while the sync engine records the second window's conflict.
    const update = getOutbox().update.bind(getOutbox())
    spyOn(getOutbox(), 'update').mockImplementationOnce(async (job) => {
      setOnline(false)
      await editAndSave(first, 'First')
      setOnline(true)
      return update(job)
    })
    await drain()

    expect(await queued()).toBe(2)
    expect(await conflict()).toMatchObject({ conflictRevision: 'r2' })
  })
})

describe('a save set aside while another window renames the document', () => {
  test('uploads with its own name, which stays once the renamed save is discarded', async () => {
    const first = await openWindow()
    const second = await openWindow()
    setOnline(false)
    await editAndSave(second, 'Second')
    first.state.documentName = 'Renamed'
    await editAndSave(first, 'First')

    setOnline(true)
    await drain()
    expect(storage.provider.documents.get(binding.documentId)?.name).toBe('Design')

    await takeStoredVersion(binding.documentId, await offeredConflict(binding.documentId))
    await drain()

    expect(storage.provider.documents.get(binding.documentId)?.name).toBe('Design')
    expect(await queued()).toBe(0)
  })
})

describe('a save whose cleanup fails once it is queued', () => {
  test('is saved, and the next save builds on it', async () => {
    const first = await openWindow()
    const second = await openWindow()
    setOnline(false)
    await editAndSave(second, 'Second')
    // Dropping what was kept of the save it was made from fails once its own is queued.
    spyOn(storage.store, 'dropKeptSaves').mockRejectedValueOnce(new Error('database closed'))
    first.graph.createNode('FRAME', first.state.currentPageId, { name: 'First' })
    first.markDocumentChanged()

    expect(await first.saveFigFile()).toBe(true)

    const copy = await storage.store.getMeta(binding.documentId)
    expect(first.getStorageSaveBase()?.localRevision).toBe(copy?.revision)
    setOnline(true)
    await drain()
    expect(await queued()).toBe(1)
    expect(await conflict()).toMatchObject({ revision: copy?.revision })
  })
})

describe('a save whose lineage write fails once it is queued', () => {
  test('is saved, and the next save builds on it', async () => {
    const first = await openWindow()
    const second = await openWindow()
    storage.provider.saveElsewhere(binding.documentId, new Uint8Array([9]))
    setOnline(false)
    await editAndSave(second, 'Second')
    await editAndSave(first, 'First')
    setOnline(true)
    await drain()
    // The second window's save is replaced and builds on the stored version, while the first
    // window's, which holds the copy, waits on a conflict of its own.
    await replaceStoredVersion(binding.documentId, await offeredConflict(binding.documentId))
    setOnline(false)
    // Recording what the second window's next save builds on fails once it is queued.
    const updateMeta = storage.store.updateMeta.bind(storage.store)
    spyOn(storage.store, 'updateMeta').mockImplementationOnce(async (id, patch, options) => {
      if (isEqual(Object.keys(patch), ['remoteRevision'])) throw new Error('database closed')
      return updateMeta(id, patch, options)
    })
    second.graph.createNode('FRAME', second.state.currentPageId, { name: 'Again' })
    second.markDocumentChanged()
    // Whether or not the save says it failed, it is queued.
    await second.saveFigFile().catch(() => false)
    await editAndSave(second, 'Next')

    // The first window's save conflicts as it is sent, and the person takes the stored version.
    setOnline(true)
    await drain()
    await takeStoredVersion(binding.documentId, await offeredConflict(binding.documentId))
    await drain()

    // Its two saves upload as one, with nothing conflicting.
    expect(await conflict()).toBeNull()
    expect(await queued()).toBe(0)
    expect(await framesIn(stored())).toEqual(['Second', 'Again', 'Next'])
  })
})
