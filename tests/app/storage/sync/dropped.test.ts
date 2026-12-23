import { describe, expect, spyOn, test } from 'bun:test'

import {
  dropCanvasSaves,
  followUpload,
  getOutbox,
  keepBothVersions,
  replaceStoredVersion,
  takeStoredVersion
} from '@/app/storage/sync'

import { drainStorageSync as drain, offeredConflict } from '#tests/helpers/storage/revisions'
import { binding, setOnline, useStorageWindows } from '#tests/helpers/storage/windows'

const storage = useStorageWindows()
const { openWindow, editAndSave, stored, local, queued, conflict } = storage

describe('a room’s save over another window’s conflicting save, dropped once its tab stops saving', () => {
  /**
   * Another window's save conflicts with a revision stored elsewhere; the room's tab then saves,
   * which takes the copy and sets the other save aside, and drops its save once it stops saving.
   */
  async function droppedRoomSaveOverConflict({ interrupted = false } = {}) {
    const outside = await openWindow()
    const room = await openWindow()
    storage.provider.saveElsewhere(binding.documentId, new Uint8Array([9]))
    setOnline(false)
    const outsideWork = await editAndSave(outside, 'Outside')
    setOnline(true)
    await drain()
    const offered = await offeredConflict(binding.documentId)
    setOnline(false)
    await editAndSave(room, 'Room')
    const roomSave = room.getStorageSaveBase()?.localRevision
    if (roomSave == null) throw new Error('Expected the room’s save')
    const dropping = dropCanvasSaves(binding.documentId, new Set([roomSave]))
    if (interrupted) await expect(dropping).rejects.toThrow('the tab closed')
    else await dropping
    setOnline(true)
    await drain()
    expect(await conflict()).toEqual(offered)
    return { offered, outsideWork, outside, room, roomSave }
  }

  test('lets the person take the stored version', async () => {
    const { offered } = await droppedRoomSaveOverConflict()

    await takeStoredVersion(binding.documentId, offered)
    await drain()

    expect(await conflict()).toBeNull()
    expect(await queued()).toBe(0)
    expect(await local()).toEqual([9])
    expect(await storage.store.getMeta(binding.documentId)).toMatchObject({ syncStatus: 'synced' })
  })

  test('lets the person replace the stored version with it', async () => {
    const { offered, outsideWork } = await droppedRoomSaveOverConflict()

    await replaceStoredVersion(binding.documentId, offered)
    await drain()

    expect(await conflict()).toBeNull()
    expect(await queued()).toBe(0)
    expect(stored()).toEqual(outsideWork)
    // The copy, which held the dropped save nothing sends, takes what the replace stored.
    expect(await local()).toEqual(outsideWork)
    expect(await storage.store.getMeta(binding.documentId)).toMatchObject({ syncStatus: 'synced' })
  })

  test('lets the person keep both', async () => {
    const { offered, outsideWork } = await droppedRoomSaveOverConflict()

    const copy = await keepBothVersions(binding.documentId, 'Design (outside)', offered)
    await drain()

    expect([...((await storage.store.readFig(copy.id)) ?? [])]).toEqual(outsideWork)
    expect(await conflict()).toBeNull()
    expect(await local()).toEqual([9])
  })

  test('lets the person take the stored version when the drop stops once the save is gone', async () => {
    const remove = getOutbox().remove.bind(getOutbox())
    spyOn(getOutbox(), 'remove').mockImplementationOnce(async (id) => {
      await remove(id)
      throw new Error('the tab closed')
    })
    const { offered } = await droppedRoomSaveOverConflict({ interrupted: true })

    await takeStoredVersion(binding.documentId, offered)
    await drain()

    expect(await conflict()).toBeNull()
    expect(await local()).toEqual([9])
  })

  test('leaves the save queued, and the choice working, when the drop stops before removing it', async () => {
    spyOn(getOutbox(), 'remove').mockRejectedValueOnce(new Error('the tab closed'))
    const { offered, roomSave } = await droppedRoomSaveOverConflict({ interrupted: true })
    expect((await getOutbox().list()).map((job) => job.revision)).toContain(roomSave)

    await takeStoredVersion(binding.documentId, offered)
    await drain()

    // The room's save, still queued, uploads in turn and conflicts with the stored version.
    expect(await conflict()).toMatchObject({ revision: roomSave })
  })

  test('the copy is what Replace stored, and later saves build on it', async () => {
    const { offered, outsideWork, outside, room } = await droppedRoomSaveOverConflict()
    await replaceStoredVersion(binding.documentId, offered)
    await drain()
    expect(await followUpload(binding.documentId)).toBe('uploaded')

    // The window whose save it was saves on it, and uploads on what it stored.
    const next = await editAndSave(outside, 'Outside, more')
    await drain()
    expect(stored()).toEqual(next)
    expect(await conflict()).toBeNull()
    // The room's tab, whose save was dropped, saves on the revision before: that conflicts.
    await editAndSave(room, 'Room, more')
    await drain()
    expect(stored()).toEqual(next)
    expect(await conflict()).not.toBeNull()
    expect(outsideWork).not.toEqual(next)
  })
})
