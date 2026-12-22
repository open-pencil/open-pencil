import 'fake-indexeddb/auto'
import { afterEach, describe, expect, spyOn, test } from 'bun:test'

import { createDeferred } from '@open-pencil/std/async'

import { restartCloudRoom, stopWithTab } from '@/app/cloud/rooms/live'
import { roomForStore } from '@/app/collab/rooms'
import { readStorageConflict } from '@/app/storage/sync'

import { openRoom, runCleanups, startRelay, until } from '#tests/helpers/collab/cloud'
import {
  holdNextCopyWrite,
  isElected,
  joinAsSaver,
  joinFirstEditor,
  settle
} from '#tests/helpers/collab/saver'
import { drainStorageSync as drain } from '#tests/helpers/storage/revisions'
import { binding, setOnline, useStorageWindows } from '#tests/helpers/storage/windows'

const storage = useStorageWindows()
const { openWindow, editAndSave, local, queued } = storage

afterEach(runCleanups)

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

describe('a room whose restore cannot be downloaded', () => {
  test('saves on as before, and its edits wait on the restored version rather than replace it', async () => {
    const inRoom = await openWindow()
    const relay = await startRelay()
    const room = openRoom(relay, inRoom, { documentId: binding.documentId, name: 'Grace' })
    // The tab's live room, which leaving stops, as one joined for its document is.
    stopWithTab(inRoom, room)
    await until(() => room.session.roomHasDocument() && inRoom.state.autosaveEnabled)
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

describe('a room restored again after its restore failed', () => {
  /** The saver's save waits to upload, and the document is restored to a version elsewhere. */
  async function restoredOverRoomSave() {
    const inRoom = await openWindow()
    const room = openRoom(await startRelay(), inRoom, {
      documentId: binding.documentId,
      name: 'Grace'
    })
    // The tab's live room, which leaving stops, as one joined for its document is.
    stopWithTab(inRoom, room)
    await until(() => room.session.roomHasDocument() && inRoom.state.autosaveEnabled)
    setOnline(false)
    await editAndSave(inRoom, 'Room')
    storage.provider.saveElsewhere(binding.documentId, new Uint8Array(storage.stored()))
    return { inRoom, roomSave: inRoom.getStorageSaveBase()?.localRevision }
  }

  test('drops the room’s save once the restored version downloads', async () => {
    const { inRoom } = await restoredOverRoomSave()
    spyOn(storage.provider.adapter, 'getDocument').mockRejectedValueOnce(new Error('offline'))
    await expect(restartCloudRoom(inRoom)).rejects.toThrow('offline')

    await restartCloudRoom(inRoom)

    expect(await queued()).toBe(0)
    expect(await local()).toEqual(storage.stored())
  })

  test('drops the room’s save that dropping failed to', async () => {
    const { inRoom, roomSave } = await restoredOverRoomSave()
    const dropKeptSaves = storage.store.dropKeptSaves.bind(storage.store)
    let failed = false
    spyOn(storage.store, 'dropKeptSaves').mockImplementation(async (id, revision) => {
      if (revision !== roomSave || failed) return dropKeptSaves(id, revision)
      failed = true
      throw new Error('database closed')
    })
    await expect(restartCloudRoom(inRoom)).rejects.toThrow('database closed')

    await restartCloudRoom(inRoom)

    expect(await queued()).toBe(0)
    expect(await local()).toEqual(storage.stored())
  })

  test('drops the room’s save once its tab restored another document meanwhile', async () => {
    const { inRoom } = await restoredOverRoomSave()
    spyOn(storage.provider.adapter, 'getDocument').mockRejectedValueOnce(new Error('offline'))
    await expect(restartCloudRoom(inRoom)).rejects.toThrow('offline')
    // The tab moves to another document, which is restored too, and comes back.
    const other = { ...binding, documentId: crypto.randomUUID() }
    storage.provider.saveElsewhere(other.documentId, new Uint8Array(storage.stored()))
    // This device has a copy of it, as one opened before.
    await storage.store.writeCanvas({
      ...binding,
      id: other.documentId,
      name: 'Other',
      figBytes: new Uint8Array(storage.stored())
    })
    const base = { localRevision: null, remoteRevision: null }
    inRoom.setStorageDocumentSource(other, 'Other', base)
    await restartCloudRoom(inRoom)
    inRoom.setStorageDocumentSource(binding, 'Design', base)

    await restartCloudRoom(inRoom)

    expect(await queued()).toBe(0)
    expect(await local()).toEqual(storage.stored())
  })
})

describe('a room found restored once its tab moved to another document', () => {
  test('leaves the other document’s room and saves as they are', async () => {
    const inRoom = await openWindow()
    // The saver finds the room current as it is elected, then checks again as it catches up.
    const checked = createDeferred<undefined>()
    const answer = createDeferred<boolean>()
    let checks = 0
    let restoring: Promise<void> | undefined
    const room = openRoom(await startRelay(), inRoom, {
      documentId: binding.documentId,
      name: 'Grace',
      roomIsCurrent: () => {
        if (++checks === 1) return Promise.resolve(true)
        checked.resolve(undefined)
        return answer.promise
      },
      onRestored: () => {
        restoring = restartCloudRoom(inRoom)
      }
    })
    stopWithTab(inRoom, room)
    await checked.promise

    // The tab moves to another document and joins its room, where it saves.
    const other = { ...binding, documentId: crypto.randomUUID() }
    storage.provider.saveElsewhere(other.documentId, new Uint8Array(storage.stored()))
    inRoom.setStorageDocumentSource(other, 'Other', { localRevision: null, remoteRevision: null })
    const otherRoom = openRoom(await startRelay(), inRoom, {
      documentId: other.documentId,
      name: 'Grace'
    })
    stopWithTab(inRoom, otherRoom)
    await until(() => otherRoom.session.roomHasDocument() && inRoom.state.autosaveEnabled)
    setOnline(false)
    await editAndSave(inRoom, 'Other')
    const otherSave = [...((await storage.store.readFig(other.documentId)) ?? [])]
    // The first document's room then turns out to be restored.
    answer.resolve(false)
    await restoring?.catch(() => undefined)
    setOnline(true)
    await settle()

    expect(roomForStore(inRoom)).toBe(otherRoom.session)
    expect([...(storage.provider.documents.get(other.documentId)?.bytes ?? [])]).toEqual(otherSave)
  })
})
