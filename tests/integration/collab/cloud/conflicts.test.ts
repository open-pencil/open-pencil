import 'fake-indexeddb/auto'
import { afterEach, describe, expect, spyOn, test } from 'bun:test'

import { createDeferred } from '@open-pencil/std/async'

import { CloudRoomSaveError, resolveCloudConflict } from '@/app/cloud/documents/conflict'
import { cloudSyncState } from '@/app/cloud/documents/status'
import { stopWithTab } from '@/app/cloud/rooms/live'
import { isRoomOwnConflict, roomSavesOf } from '@/app/cloud/rooms/saver'
import { roomForStore } from '@/app/collab/rooms'
import * as sync from '@/app/storage/sync'
import { getOutbox, readStorageConflict } from '@/app/storage/sync'
import { emitStorageWorkspaceEvent } from '@/app/storage/workspace/events'

import {
  forgetRoomCopy,
  openRoom,
  runCleanups,
  startRelay,
  until
} from '#tests/helpers/collab/cloud'
import {
  holdNextCopyWrite,
  holdNextListing,
  joinAsSaver,
  joinFirstEditor,
  settle,
  watchUploads
} from '#tests/helpers/collab/saver'
import { drainStorageSync as drain, offeredConflict } from '#tests/helpers/storage/revisions'
import { binding, setOnline, useStorageWindows } from '#tests/helpers/storage/windows'

const storage = useStorageWindows()
const { openWindow, editAndSave, local, queued } = storage

afterEach(runCleanups)

/**
 * A tab outside the room saves offline, a collaborator stores a revision meanwhile, and the save
 * conflicts with it; then the other tab joins the room, saves for it, and saves a checkpoint.
 */
async function outsideConflictBehindRoom() {
  const outside = await openWindow()
  const inRoom = await openWindow()
  const uploads = watchUploads(storage.provider)
  setOnline(false)
  const outsideWork = await editAndSave(outside, 'Outside')
  storage.provider.saveElsewhere(binding.documentId, new Uint8Array([9]))
  setOnline(true)
  await drain()
  await joinAsSaver(inRoom)
  await editAndSave(inRoom, 'Room')
  await settle()
  return { outside, outsideWork, inRoom, uploads }
}

describe('a Cloud room’s saver and a save made outside the room on its device', () => {
  test('leaves the conflict of the save the room does not hold for the person', async () => {
    const { outside, uploads } = await outsideConflictBehindRoom()
    const sent = uploads.sent()
    await settle()

    // Only the outside save's own upload was sent; the saver did not retry it or replace with it.
    expect(sent).toBe(1)
    expect(uploads.sent()).toBe(sent)
    expect(uploads.stores).toEqual([])
    // The room's tab shows the conflict, and the choice is for the save made outside the room.
    const meta = await storage.store.getMeta(binding.documentId)
    const conflicted = (await readStorageConflict(binding.documentId)) !== null
    expect(cloudSyncState(meta, false, true, conflicted)).toBe('conflict')
    expect(await offeredConflict(binding.documentId)).toMatchObject({
      revision: outside.getStorageSaveBase()?.localRevision,
      conflictRevision: 'r2'
    })
    expect(await queued()).toBe(2)
  })

  test('stores the room’s checkpoint once the person takes the stored version in its tab', async () => {
    const { inRoom, outsideWork, uploads } = await outsideConflictBehindRoom()

    // The stored version is no `.fig`: reloading the room's tab with it would fail.
    await resolveCloudConflict(
      inRoom,
      'use-cloud',
      'Design (copy)',
      await offeredConflict(binding.documentId)
    )
    await settle()

    expect(uploads.stores).toEqual([await local()])
    expect(uploads.stores).not.toContainEqual(outsideWork)
    expect(await storage.store.getMeta(binding.documentId)).toMatchObject({ syncStatus: 'synced' })
    expect(await queued()).toBe(0)
  })

  test('stores the room’s checkpoint once the person keeps both in its tab', async () => {
    const { inRoom, outsideWork, uploads } = await outsideConflictBehindRoom()

    await resolveCloudConflict(
      inRoom,
      'keep-both',
      'Design (outside)',
      await offeredConflict(binding.documentId)
    )
    await settle()

    // The copy holds the outside save; the room's tab stays on the room's document.
    expect(inRoom.getStorageBinding()).toBe(binding)
    expect(uploads.stores).toEqual([outsideWork, await local()])
    expect(storage.stored()).toEqual(await local())
    expect(await storage.store.getMeta(binding.documentId)).toMatchObject({ syncStatus: 'synced' })
    expect(await queued()).toBe(0)
  })
})

describe('a Cloud room’s saver', () => {
  test('replaces a revision its own save conflicts with', async () => {
    const inRoom = await openWindow()
    const uploads = watchUploads(storage.provider)
    await joinAsSaver(inRoom)
    storage.provider.saveElsewhere(binding.documentId, new Uint8Array([9]))
    await editAndSave(inRoom, 'Room')
    // The saver settles the conflict once it hears of it, apart from the queue's drain.
    await settle()
    await until(() => uploads.stores.length > 0)
    await settle()

    expect(storage.bases()).toEqual(['r1', 'r2'])
    expect(uploads.stores).toEqual([await local()])
    expect(await storage.store.getMeta(binding.documentId)).toMatchObject({ syncStatus: 'synced' })
    expect(await queued()).toBe(0)
  })
})

describe('a Cloud room’s saver and what it made', () => {
  test('leaves the conflict of an outside save its tab opened when it cannot catch up', async () => {
    const outside = await openWindow()
    const uploads = watchUploads(storage.provider)
    setOnline(false)
    const outsideWork = await editAndSave(outside, 'Outside')
    storage.provider.saveElsewhere(binding.documentId, new Uint8Array([9]))
    setOnline(true)
    await drain()
    // This tab opens the conflicted save, and saves for the room without catching up.
    const inRoom = await openWindow()
    expect(inRoom.getStorageSaveBase()?.localRevision).toBe(
      outside.getStorageSaveBase()?.localRevision
    )
    spyOn(storage.provider.adapter, 'listDocuments').mockRejectedValueOnce(new Error('offline'))
    await joinAsSaver(inRoom)
    emitStorageWorkspaceEvent({ ...binding, kind: 'changed' })
    await settle()

    expect(uploads.stores).not.toContainEqual(outsideWork)
    expect(await readStorageConflict(binding.documentId)).not.toBeNull()
  })

  test('replaces what a save it made while catching up conflicts with', async () => {
    const inRoom = await openWindow()
    const relay = await joinAsSaver(inRoom)
    const room = roomForStore(inRoom)
    await inRoom.whenSavesSettled()
    await settle()
    // Another editor saves for the room for a while; the tab catches up again once it saves.
    const first = joinFirstEditor(relay)
    await until(() => !inRoom.state.autosaveEnabled)
    const uploads = watchUploads(storage.provider)
    const listing = holdNextListing(storage.provider)
    setOnline(false)
    await first.leave()
    await listing.reached
    expect(room?.followsRoomDocument()).toBe(true)
    // A save made while the saver catches up, offline, conflicts once it is online.
    await editAndSave(inRoom, 'Room')
    listing.release()
    await until(() => inRoom.state.autosaveEnabled)
    storage.provider.saveElsewhere(binding.documentId, new Uint8Array([9]))
    setOnline(true)
    // The saver settles the conflict once it hears of it, apart from the queue's drain.
    await settle()
    await until(() => uploads.stores.length > 0)
    await settle()

    expect(uploads.stores.at(-1)).toEqual(await local())
    expect(await storage.store.getMeta(binding.documentId)).toMatchObject({ syncStatus: 'synced' })
    expect(await queued()).toBe(0)
  })

  test('a tab that views the room leaves a save made outside it waiting', async () => {
    const outside = await openWindow()
    const viewing = await openWindow()
    setOnline(false)
    await editAndSave(outside, 'Outside')
    storage.provider.saveElsewhere(binding.documentId, new Uint8Array([9]))
    setOnline(true)
    await drain()
    await editAndSave(outside, 'Outside, more')

    const relay = await startRelay()
    const room = openRoom(relay, viewing, {
      documentId: binding.documentId,
      name: 'Ben',
      permission: 'view'
    })
    await until(() => room.session.hasDocument.value)
    await settle()

    expect(await queued()).toBeGreaterThan(0)
    expect(await readStorageConflict(binding.documentId)).not.toBeNull()
  })
})

describe('a Cloud room’s tab once it stops saving for the room', () => {
  test('keeps the upload of a copy its tab moved to by keeping both', async () => {
    const inRoom = await openWindow()
    // Unsure whether the room is current, the saver leaves its own conflict to the person.
    const relay = await joinAsSaver(inRoom, async () => false)
    storage.provider.saveElsewhere(binding.documentId, new Uint8Array([9]))
    await editAndSave(inRoom, 'Room')
    await drain()
    setOnline(false)
    await resolveCloudConflict(
      inRoom,
      'keep-both',
      'Design (room)',
      await offeredConflict(binding.documentId)
    )
    const copyId = inRoom.getStorageBinding()?.documentId
    expect(copyId).not.toBe(binding.documentId)

    joinFirstEditor(relay)
    // Still in the original's room, the tab would stop saving once the other editor is there.
    await until(() => !roomForStore(inRoom) || !inRoom.state.autosaveEnabled)
    setOnline(true)
    await settle()

    expect(storage.provider.documents.has(copyId ?? '')).toBe(true)
  })

  test('keeps a save made once it saves again while the earlier ones are dropped', async () => {
    const inRoom = await openWindow()
    const relay = await joinAsSaver(inRoom)
    setOnline(false)
    await editAndSave(inRoom, 'Room')
    const reached = createDeferred<undefined>()
    const released = createDeferred<undefined>()
    const dropKeptSaves = storage.store.dropKeptSaves.bind(storage.store)
    spyOn(storage.store, 'dropKeptSaves').mockImplementationOnce(async (...args) => {
      reached.resolve(undefined)
      await released.promise
      return dropKeptSaves(...args)
    })

    // Another editor saves for the room for a moment, and leaves while this tab drops its saves.
    const first = joinFirstEditor(relay)
    await reached.promise
    await first.leave()
    await until(() => inRoom.state.autosaveEnabled)
    await editAndSave(inRoom, 'Room, again')
    released.resolve(undefined)
    setOnline(true)
    await settle()

    expect(storage.stored()).toEqual(await local())
  })
})

describe('a room’s tab moved to another document', () => {
  test('keeps its own edits and autosave once the room it left elects another saver', async () => {
    const inRoom = await openWindow()
    // Unsure whether the room is current, the saver leaves its own conflict to the person.
    const relay = await joinAsSaver(inRoom, async () => false)
    storage.provider.saveElsewhere(binding.documentId, new Uint8Array([9]))
    await editAndSave(inRoom, 'Room')
    await drain()
    await resolveCloudConflict(
      inRoom,
      'keep-both',
      'Design (room)',
      await offeredConflict(binding.documentId)
    )
    expect(inRoom.getStorageBinding()?.documentId).not.toBe(binding.documentId)
    const page = inRoom.graph.getPages()[0]
    if (!page) throw new Error('Expected a page')
    inRoom.graph.createNode('FRAME', page.id, { name: 'In the copy' })
    inRoom.markDocumentChanged()

    joinFirstEditor(relay)
    // Still in the original's room, the tab would stop saving once the other editor is there.
    await until(() => !roomForStore(inRoom) || !inRoom.state.autosaveEnabled)

    expect(inRoom.hasUnsavedChanges()).toBe(true)
    expect(inRoom.state.autosaveEnabled).toBe(true)
  })

  test('leaves the room once it is saved as a file', async () => {
    const inRoom = await openWindow()
    await joinAsSaver(inRoom)
    expect(roomForStore(inRoom)).toBeDefined()

    inRoom.setDocumentSource('Design.fig', 'fig')

    expect(roomForStore(inRoom)).toBeUndefined()
  })
})

describe('a conflict of the room’s own save in its tab', () => {
  /**
   * The saver's own save conflicts and waits for the person, as it does while the saver is unsure
   * whether the room is still the document's, after a restore elsewhere.
   */
  async function roomSaveConflict() {
    const inRoom = await openWindow()
    await joinAsSaver(inRoom, async () => false)
    storage.provider.saveElsewhere(binding.documentId, new Uint8Array([9]))
    const roomWork = await editAndSave(inRoom, 'Room')
    await drain()
    return { inRoom, roomWork, offered: await offeredConflict(binding.documentId) }
  }

  test('is the room’s own', async () => {
    const { offered } = await roomSaveConflict()
    expect(isRoomOwnConflict(binding.documentId, offered)).toBe(true)
  })

  test('is not one of a save made outside the room', async () => {
    await outsideConflictBehindRoom()
    expect(isRoomOwnConflict(binding.documentId, await offeredConflict(binding.documentId))).toBe(
      false
    )
  })

  test('refuses to take the stored version over it', async () => {
    const { inRoom, roomWork, offered } = await roomSaveConflict()

    await expect(
      resolveCloudConflict(inRoom, 'use-cloud', 'Design (copy)', offered)
    ).rejects.toBeInstanceOf(CloudRoomSaveError)
    await drain()

    expect(await readStorageConflict(binding.documentId)).toEqual(offered)
    expect(await local()).toEqual(roomWork)
  })
})

describe('a room’s saver once its tab moved to another document', () => {
  test('leaves the base of the document the tab moved to', async () => {
    const inRoom = await openWindow()
    const current = createDeferred<boolean>()
    const relay = await startRelay()
    // The saver asks whether the room is current, and the tab moves before the answer comes.
    const room = openRoom(relay, inRoom, {
      documentId: binding.documentId,
      name: 'Grace',
      roomIsCurrent: () => current.promise
    })
    await until(() => room.session.roomHasDocument() && inRoom.state.autosaveEnabled)
    const other = { ...binding, documentId: crypto.randomUUID() }
    storage.provider.saveElsewhere(other.documentId, new Uint8Array([7]))
    const base = { localRevision: null, remoteRevision: 'mine' }
    inRoom.setStorageDocumentSource(other, 'Other', base)
    expect(roomForStore(inRoom)).toBeUndefined()

    current.resolve(true)
    await settle()

    expect(inRoom.getStorageSaveBase()).toBe(base)
  })
})

describe('keeping both over a room’s own save from another window', () => {
  test('leaves the room’s edits unsaved, since the document took the stored version', async () => {
    const inRoom = await openWindow()
    const outside = await openWindow()
    const relay = await startRelay()
    // Unsure whether the room is current, the saver leaves its own conflict to the person.
    const room = openRoom(relay, inRoom, {
      documentId: binding.documentId,
      name: 'Grace',
      roomIsCurrent: async () => false
    })
    await until(() => room.session.roomHasDocument() && inRoom.state.autosaveEnabled)
    storage.provider.saveElsewhere(binding.documentId, new Uint8Array([9]))
    const page = inRoom.graph.getPages()[0]
    if (!page) throw new Error('Expected a page')
    inRoom.graph.createNode('FRAME', page.id, { name: 'Room' })
    await until(() => room.session.saves.unsaved())
    expect(await inRoom.saveFigFile()).toBe(true)
    await drain()
    expect(await readStorageConflict(binding.documentId)).not.toBeNull()
    // The room's tab holds every edit in its last save.
    inRoom.markDocumentSaved()

    // A window outside the room keeps both: the copy takes the room's save, the document the
    // stored version.
    await resolveCloudConflict(
      outside,
      'keep-both',
      'Design (room)',
      await offeredConflict(binding.documentId)
    )
    await settle()

    expect(storage.stored()).toEqual([9])
    expect(room.session.saves.unsaved()).toBe(true)
  })
})

describe('a room saver’s save made before its tab shared the document into the room', () => {
  /** The tab saves while its room has not taken its document yet, offline. */
  async function savedBeforeSharing() {
    // This device keeps no copy of the room, which another test's may have filled.
    await forgetRoomCopy(binding.documentId)
    const inRoom = await openWindow()
    const relay = await startRelay()
    // The saver reads the server to catch up with it, and that answer is slow.
    const listing = holdNextListing(storage.provider)
    const room = openRoom(relay, inRoom, { documentId: binding.documentId, name: 'Grace' })
    stopWithTab(inRoom, room)
    await listing.reached
    expect(room.session.followsRoomDocument()).toBe(false)

    setOnline(false)
    const early = await editAndSave(inRoom, 'Early')
    const revision = inRoom.getStorageSaveBase()?.localRevision ?? -1
    /** The room takes the document, and the tab saves for it, not caught up yet. */
    const share = async () => {
      await until(() => room.session.followsRoomDocument() && inRoom.state.autosaveEnabled)
    }
    return { inRoom, relay, early, revision, share, catchUp: listing.release }
  }

  test('waits for the person when the tab saves for the room, and when it stops', async () => {
    const { inRoom, relay, early, revision, share, catchUp } = await savedBeforeSharing()
    const waiting = async () => {
      const kept = await storage.store.readKeptSave(binding.documentId, revision)
      return kept && [...kept.fig]
    }
    storage.provider.saveElsewhere(binding.documentId, new Uint8Array([9]))
    const replaces = spyOn(sync, 'replaceStoredVersion')
    catchUp()
    await share()
    setOnline(true)
    await editAndSave(inRoom, 'Room')
    expect(roomSavesOf(inRoom).size).toBeGreaterThan(0)
    await settle()

    expect(replaces).not.toHaveBeenCalled()
    expect(storage.stored()).toEqual([9])
    expect(await readStorageConflict(binding.documentId)).toMatchObject({ revision })
    expect(isRoomOwnConflict(binding.documentId, await offeredConflict(binding.documentId))).toBe(
      false
    )
    expect(await waiting()).toEqual(early)

    // Another editor saves for the room, and this tab drops the room's saves.
    const drops = spyOn(sync, 'dropCanvasSaves')
    joinFirstEditor(relay)
    await until(() => drops.mock.calls.length > 0)
    await Promise.all(drops.mock.results.map((result) => result.value))
    await settle()

    expect(await readStorageConflict(binding.documentId)).toMatchObject({ revision })
    expect(await waiting()).toEqual(early)
  })

  test('uploads before the room’s, which builds on it without a conflict', async () => {
    // The saver is left waiting for the server: once caught up, it saves what is unsaved, and that
    // upload would land before or after the checks as it happens.
    const { inRoom, early, share } = await savedBeforeSharing()
    const uploads = watchUploads(storage.provider)
    await share()
    const replaces = spyOn(sync, 'replaceStoredVersion')
    await editAndSave(inRoom, 'Room')
    setOnline(true)
    await settle()

    expect(uploads.stores).toEqual([early, await local()])
    expect(storage.bases()).toEqual(['r1', 'r2'])
    expect(replaces).not.toHaveBeenCalled()
    expect(await queued()).toBe(0)
  })
})

describe('a save whose file was captured before its tab shared the document into the room', () => {
  test('names no room, though the tab followed the room before the file was read', async () => {
    await forgetRoomCopy(binding.documentId)
    const inRoom = await openWindow()
    const relay = await startRelay()
    const listing = holdNextListing(storage.provider)
    const room = openRoom(relay, inRoom, { documentId: binding.documentId, name: 'Grace' })
    stopWithTab(inRoom, room)
    await listing.reached

    // A save is written while the next one's file is captured and waits for it.
    setOnline(false)
    const write = holdNextCopyWrite(storage.store)
    inRoom.graph.createNode('FRAME', inRoom.state.currentPageId, { name: 'First' })
    inRoom.markDocumentChanged()
    const first = inRoom.saveFigFile()
    await write.reached
    inRoom.graph.createNode('FRAME', inRoom.state.currentPageId, { name: 'Second' })
    inRoom.markDocumentChanged()
    expect(room.session.followsRoomDocument()).toBe(false)
    const second = inRoom.saveFigFile()
    // The server answers, and the tab follows the room's document from now on.
    listing.release()
    await until(() => room.session.followsRoomDocument())
    write.release()
    await first
    await second

    const base = inRoom.getStorageSaveBase()
    const last = base?.localRevision
    expect(last).toEqual(expect.any(Number))
    const job = (await getOutbox().list()).find((queued) => queued.revision === last)
    expect(job).toBeDefined()
    expect(base?.roomId).toBeUndefined()
    expect(roomSavesOf(inRoom).has(last ?? -1)).toBe(false)
  })
})
