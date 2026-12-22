import 'fake-indexeddb/auto'
import { afterEach, describe, expect, spyOn, test } from 'bun:test'

import { createDeferred } from '@open-pencil/std/async'

import { CloudRoomSaveError, resolveCloudConflict } from '@/app/cloud/documents/conflict'
import { cloudSyncState } from '@/app/cloud/documents/status'
import { restartCloudRoom, stopWithTab } from '@/app/cloud/rooms/live'
import { isRoomOwnConflict } from '@/app/cloud/rooms/saver'
import { roomForStore } from '@/app/collab/rooms'
import { readStorageConflict } from '@/app/storage/sync'
import { emitStorageWorkspaceEvent } from '@/app/storage/workspace/events'

import { openRoom, runCleanups, startRelay, until } from '#tests/helpers/collab/cloud'
import {
  holdNextCopyWrite,
  holdNextListing,
  isElected,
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
    const uploads = watchUploads(storage.provider)
    const listing = holdNextListing(storage.provider)
    setOnline(false)
    const relay = joinAsSaver(inRoom)
    await listing.reached
    // A save made while the saver catches up, offline, conflicts once it is online.
    await editAndSave(inRoom, 'Room')
    listing.release()
    await relay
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

describe('a room restored to a version while its saver saves', () => {
  test('drops the room’s save still on its way with the room’s others', async () => {
    const inRoom = await openWindow()
    await joinAsSaver(inRoom)
    setOnline(false)
    const reached = createDeferred<undefined>()
    const released = createDeferred<undefined>()
    const writeCanvas = storage.store.writeCanvas.bind(storage.store)
    spyOn(storage.store, 'writeCanvas').mockImplementationOnce(async (input) => {
      reached.resolve(undefined)
      await released.promise
      return writeCanvas(input)
    })
    const page = inRoom.graph.getPages()[0]
    if (!page) throw new Error('Expected a page')
    inRoom.graph.createNode('FRAME', page.id, { name: 'Room' })
    inRoom.markDocumentChanged()
    const saving = inRoom.saveFigFile()
    await reached.promise

    // The document is restored elsewhere while the room's save is written.
    const restarting = restartCloudRoom(inRoom)
    released.resolve(undefined)
    await saving
    await restarting

    expect(await queued()).toBe(0)
    expect(await local()).toEqual(storage.stored())
  })

  test('leaves the room of a document its tab moved to while the save lands', async () => {
    const inRoom = await openWindow()
    await joinAsSaver(inRoom)
    setOnline(false)
    const write = holdNextCopyWrite(storage.store)
    const page = inRoom.graph.getPages()[0]
    if (!page) throw new Error('Expected a page')
    inRoom.graph.createNode('FRAME', page.id, { name: 'Room' })
    inRoom.markDocumentChanged()
    const saving = inRoom.saveFigFile()
    await write.reached

    // The document is restored elsewhere while the room's save is written, and the tab moves to
    // another document, whose room it joins, before the save lands.
    const restarting = restartCloudRoom(inRoom)
    const other = { ...binding, documentId: crypto.randomUUID() }
    inRoom.setStorageDocumentSource(other, 'Other', { localRevision: null, remoteRevision: null })
    const otherRoom = openRoom(await startRelay(), inRoom, {
      documentId: other.documentId,
      name: 'Grace'
    })
    write.release()
    await saving
    await restarting

    expect(roomForStore(inRoom)).toBe(otherRoom.session)
  })

  test('drops a save of a tenure that ended twice while a save was on its way', async () => {
    const inRoom = await openWindow()
    const relay = await startRelay()
    const room = openRoom(relay, inRoom, { documentId: binding.documentId, name: 'Grace' })
    // The tab's live room, which leaving stops, as one joined for its document is.
    stopWithTab(inRoom, room)
    await until(() => room.session.roomHasDocument() && inRoom.state.autosaveEnabled)
    setOnline(false)
    // The room's save waits to upload, and the tab's next save is on its way, and fails.
    const page = inRoom.graph.getPages()[0]
    if (!page) throw new Error('Expected a page')
    inRoom.graph.createNode('FRAME', page.id, { name: 'Room' })
    inRoom.markDocumentChanged()
    expect(await inRoom.saveFigFile()).toBe(true)
    const reached = createDeferred<undefined>()
    const released = createDeferred<undefined>()
    spyOn(storage.store, 'writeCanvas').mockImplementationOnce(async () => {
      reached.resolve(undefined)
      await released.promise
      throw new Error('disk full')
    })
    inRoom.graph.createNode('FRAME', page.id, { name: 'Room, more' })
    inRoom.markDocumentChanged()
    const failing = inRoom.saveFigFile().catch(() => false)
    await reached.promise

    // The document is restored elsewhere, and the tab stops saving, saves again, and stops again.
    const restarting = restartCloudRoom(inRoom)
    const first = joinFirstEditor(relay)
    await until(() => !isElected(room))
    await first.leave()
    await until(() => inRoom.state.autosaveEnabled)
    joinFirstEditor(relay, 2)
    await until(() => !inRoom.state.autosaveEnabled)
    released.resolve(undefined)
    await failing
    await restarting

    expect(await queued()).toBe(0)
    expect(await local()).toEqual(storage.stored())
  })

  test('drops the room’s autosave that started just before', async () => {
    const inRoom = await openWindow()
    await joinAsSaver(inRoom)
    setOnline(false)
    const page = inRoom.graph.getPages()[0]
    if (!page) throw new Error('Expected a page')
    inRoom.graph.createNode('FRAME', page.id, { name: 'Room' })
    inRoom.markDocumentChanged()
    // Autosave saves the edit, and the document is restored elsewhere as it starts.
    inRoom.setAutosave(true)
    await restartCloudRoom(inRoom)
    await inRoom.whenSavesSettled()

    expect(await queued()).toBe(0)
    expect(await local()).toEqual(storage.stored())
  })
})

describe('a room restored while its demoted saver drops the room’s saves', () => {
  /**
   * The tab saves for its live room and saves offline, then another editor saves for the room,
   * and the tab drops its save; dropping what was kept of it runs `drop` instead.
   */
  async function demotedWhileDropping(drop: (dropKept: () => Promise<void>) => Promise<void>) {
    const inRoom = await openWindow()
    const relay = await startRelay()
    const room = openRoom(relay, inRoom, { documentId: binding.documentId, name: 'Grace' })
    // The tab's live room, which leaving stops, as one joined for its document is.
    stopWithTab(inRoom, room)
    await until(() => room.session.roomHasDocument() && inRoom.state.autosaveEnabled)
    setOnline(false)
    await editAndSave(inRoom, 'Room')
    const roomSave = inRoom.getStorageSaveBase()?.localRevision
    const dropKeptSaves = storage.store.dropKeptSaves.bind(storage.store)
    const dropping = createDeferred<undefined>()
    spyOn(storage.store, 'dropKeptSaves').mockImplementation(async (id, revision) => {
      if (revision !== roomSave) return dropKeptSaves(id, revision)
      dropping.resolve(undefined)
      // Only the demoted saver's drop: a restore's drop of the same save goes ahead.
      ;(storage.store.dropKeptSaves as ReturnType<typeof spyOn>).mockRestore()
      await drop(() => dropKeptSaves(id, revision))
    })
    joinFirstEditor(relay)
    await dropping.promise
    return inRoom
  }

  test('drops the save the demoted saver is still dropping', async () => {
    const released = createDeferred<undefined>()
    const inRoom = await demotedWhileDropping(async (dropKept) => {
      await released.promise
      await dropKept()
    })

    await restartCloudRoom(inRoom)
    released.resolve(undefined)
    await settle()

    expect(await queued()).toBe(0)
    expect(await local()).toEqual(storage.stored())
  })

  test('drops the save the demoted saver failed to drop', async () => {
    const reported = createDeferred<undefined>()
    spyOn(console, 'warn').mockImplementation(() => reported.resolve(undefined))
    const inRoom = await demotedWhileDropping(async () => {
      throw new Error('database closed')
    })
    // The document is restored once the failure is told.
    await reported.promise

    await restartCloudRoom(inRoom)
    await settle()

    expect(await queued()).toBe(0)
    expect(await local()).toEqual(storage.stored())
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

describe('a room whose restore cannot be downloaded', () => {
  test('saves on as before, and its edits wait on the restored version rather than replace it', async () => {
    const inRoom = await openWindow()
    await joinAsSaver(inRoom)
    // The document is restored to a version elsewhere, and this device cannot download it.
    storage.provider.saveElsewhere(binding.documentId, new Uint8Array([9]))
    spyOn(storage.provider.adapter, 'getDocument').mockRejectedValueOnce(new Error('offline'))

    await expect(restartCloudRoom(inRoom)).rejects.toThrow('offline')

    expect(inRoom.getStorageBinding()).toBe(binding)
    expect(inRoom.state.autosaveEnabled).toBe(true)
    await editAndSave(inRoom, 'After')
    await drain()
    expect(storage.stored()).toEqual([9])
    expect(await readStorageConflict(binding.documentId)).not.toBeNull()
  })
})
