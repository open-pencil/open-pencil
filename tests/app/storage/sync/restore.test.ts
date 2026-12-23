import { afterEach, describe, expect, spyOn, test } from 'bun:test'

import { createDeferred, createMutex } from '@open-pencil/std/async'

import {
  adoptStoredVersion,
  getOutbox,
  kickSyncEngine,
  replaceStoredVersion,
  type StorageContentWithBase
} from '@/app/storage/sync'
import { setEngineTurnsForTests } from '@/app/storage/sync/turns'

import { drainStorageSync as drain, offeredConflict } from '#tests/helpers/storage/revisions'
import { binding, setOnline, useStorageWindows } from '#tests/helpers/storage/windows'

const storage = useStorageWindows()
const { openWindow, editAndSave, stored, local, keptSaves } = storage

describe('a restore over a room’s save while another window’s save can upload', () => {
  afterEach(() => setEngineTurnsForTests(null))

  /**
   * The engine takes its turns through a lock the test sees: `contended` settles once its turn is
   * asked for while another holds it.
   */
  function watchEngineTurns() {
    const lock = createMutex()
    let busy = false
    const contended = createDeferred<undefined>()
    setEngineTurnsForTests((pump) => {
      if (busy) contended.resolve(undefined)
      return lock.run(async () => {
        busy = true
        try {
          await pump()
        } finally {
          busy = false
        }
      })
    })
    return { contended: contended.promise }
  }

  /** The bytes and revision the provider holds for the document now. */
  function server() {
    const document = storage.provider.documents.get(binding.documentId)
    if (!document) throw new Error('Expected the stored document')
    return { bytes: [...document.bytes], revision: document.revision }
  }

  /** The copy and what the restore returned are the provider's revision as it stands now. */
  async function expectServerVersion(restored: StorageContentWithBase) {
    const now = server()
    expect([...restored.bytes]).toEqual(now.bytes)
    expect(restored.base.remoteRevision).toBe(now.revision)
    expect(await local()).toEqual(now.bytes)
    expect(await storage.store.getMeta(binding.documentId)).toMatchObject({
      syncStatus: 'synced',
      syncedRemoteRevision: now.revision
    })
  }

  /**
   * The room's tab saves on the revision before a restore elsewhere, while another window that
   * opened the restored version has a save of it waiting: the room's save sets it aside.
   */
  async function roomSaveOverRestoredSave() {
    const room = await openWindow()
    storage.provider.saveElsewhere(binding.documentId, new Uint8Array(stored()))
    const outside = await openWindow()
    setOnline(false)
    await editAndSave(outside, 'Outside')
    await editAndSave(room, 'Room')
    const roomSave = room.getStorageSaveBase()?.localRevision
    if (roomSave == null) throw new Error('Expected the room’s save')
    return roomSave
  }

  test('waits for a save of the restored version that is uploading, and takes what it stored', async () => {
    const turns = watchEngineTurns()
    const roomSave = await roomSaveOverRestoredSave()
    const write = storage.provider.holdNextWrite()
    setOnline(true)
    void kickSyncEngine()
    await write.reached
    // The save is stored once the restore downloads, and recorded here once the restore is done,
    // unless the restore waits for it.
    const downloading = createDeferred<undefined>()
    const getDocument = storage.provider.adapter.getDocument.bind(storage.provider.adapter)
    spyOn(storage.provider.adapter, 'getDocument').mockImplementation((id) => {
      downloading.resolve(undefined)
      return getDocument(id)
    })
    const done = createDeferred<undefined>()
    const updateMeta = storage.store.updateMeta.bind(storage.store)
    spyOn(storage.store, 'updateMeta').mockImplementation(async (id, patch, options) => {
      if ('syncedRevision' in patch) await Promise.race([done.promise, turns.contended])
      return updateMeta(id, patch, options)
    })
    void Promise.race([downloading.promise, turns.contended]).then(() => write.release())

    const restored = await adoptStoredVersion(binding.documentId, new Set([roomSave]))
    done.resolve(undefined)
    await drain()

    await expectServerVersion(restored)
  })

  test('waits for a replaced save of a lower revision that is uploading, and takes what it stored', async () => {
    // The provider cannot name the revision a save conflicts with, so a replace looks it up.
    storage.provider.hideConflictRevisions()
    const room = await openWindow()
    const outside = await openWindow()
    setOnline(false)
    await editAndSave(outside, 'Outside')
    const outsideSave = outside.getStorageSaveBase()?.localRevision
    await editAndSave(room, 'Room')
    const firstRoomSave = room.getStorageSaveBase()?.localRevision
    if (outsideSave == null || firstRoomSave == null) throw new Error('Expected both saves')
    // The document is restored elsewhere, the outside save conflicts, and the room restores.
    storage.provider.saveElsewhere(binding.documentId, new Uint8Array(stored()))
    setOnline(true)
    await drain()
    const firstRestore = await adoptStoredVersion(binding.documentId, new Set([firstRoomSave]))
    setOnline(false)
    room.setStorageSaveBase(firstRestore.base)
    await editAndSave(room, 'Room, again')
    const roomSave = room.getStorageSaveBase()?.localRevision
    if (roomSave == null) throw new Error('Expected the room’s save')
    // Restored again, and the person replaces with the outside save, which now builds on it.
    storage.provider.saveElsewhere(binding.documentId, new Uint8Array(stored()))
    await replaceStoredVersion(binding.documentId, await offeredConflict(binding.documentId))
    const before = await storage.store.getMeta(binding.documentId)
    expect(before).toMatchObject({ revision: roomSave })
    expect(before?.syncedRevision).toBeGreaterThan(outsideSave)
    const write = storage.provider.holdNextWrite()
    setOnline(true)
    void kickSyncEngine()
    await write.reached

    const restoring = adoptStoredVersion(binding.documentId, new Set([roomSave]))
    write.release()
    const restored = await restoring
    await drain()

    await expectServerVersion(restored)
  })

  test('refuses while another window’s save cannot upload, and leaves everything as it was', async () => {
    const roomSave = await roomSaveOverRestoredSave()
    spyOn(storage.provider.adapter, 'putDocument').mockRejectedValue(new Error('network'))
    const copy = await local()
    const jobs = await getOutbox().list()
    const kept = await keptSaves()
    setOnline(true)

    await expect(adoptStoredVersion(binding.documentId, new Set([roomSave]))).rejects.toThrow(
      'still uploading'
    )

    expect(await local()).toEqual(copy)
    expect((await getOutbox().list()).map((job) => job.revision)).toEqual(
      jobs.map((job) => job.revision)
    )
    expect(await keptSaves()).toBe(kept)
  })
})
