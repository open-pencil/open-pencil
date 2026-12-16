import 'fake-indexeddb/auto'
import { afterEach, describe, expect, spyOn, test } from 'bun:test'

import { createDeferred } from '@open-pencil/std/async'

import { resolveCloudConflict } from '@/app/cloud/documents/conflict'
import { cloudSyncState } from '@/app/cloud/documents/status'
import type { EditorStore } from '@/app/editor/session'
import { emitStorageWorkspaceEvent } from '@/app/storage/workspace/events'

import { openRoom, runCleanups, startRelay, until } from '#tests/helpers/collab/cloud'
import { drainStorageSync as drain, offeredConflict } from '#tests/helpers/storage/revisions'
import { binding, setOnline, useStorageWindows } from '#tests/helpers/storage/windows'

const storage = useStorageWindows()
const { openWindow, editAndSave, local, queued } = storage

afterEach(runCleanups)

/** The bytes of every revision the provider stores from now on, and how many uploads it was sent. */
function watchUploads() {
  const stores: number[][] = []
  let sent = 0
  const put = storage.provider.adapter.putDocument.bind(storage.provider.adapter)
  spyOn(storage.provider.adapter, 'putDocument').mockImplementation(async (...args) => {
    sent++
    const written = await put(...args)
    stores.push([...args[1]])
    return written
  })
  return { stores, sent: () => sent }
}

/** `store` joins the document's room alone, so it saves for it. */
async function joinAsSaver(store: EditorStore) {
  const relay = await startRelay()
  const room = openRoom(relay, store, { documentId: binding.documentId, name: 'Grace' })
  await until(() => room.session.roomHasDocument() && store.state.autosaveEnabled)
  return relay
}

/** The next listing of the provider's documents waits for `release`, as a slow server's does. */
function holdNextListing() {
  const reached = createDeferred<undefined>()
  const released = createDeferred<undefined>()
  const list = storage.provider.adapter.listDocuments.bind(storage.provider.adapter)
  spyOn(storage.provider.adapter, 'listDocuments').mockImplementationOnce(async () => {
    reached.resolve(undefined)
    await released.promise
    return list()
  })
  return { reached: reached.promise, release: () => released.resolve(undefined) }
}

/** Drains the queue until the room's saver has settled what it settles. */
async function settle() {
  for (let round = 0; round < 3; round++) await drain()
}

/**
 * A tab outside the room saves offline, a collaborator stores a revision meanwhile, and the save
 * conflicts with it; then the other tab joins the room, saves for it, and saves a checkpoint.
 */
async function outsideConflictBehindRoom() {
  const outside = await openWindow()
  const inRoom = await openWindow()
  const uploads = watchUploads()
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
    expect(cloudSyncState(meta, false, true)).toBe('conflict')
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
    const uploads = watchUploads()
    await joinAsSaver(inRoom)
    storage.provider.saveElsewhere(binding.documentId, new Uint8Array([9]))
    await editAndSave(inRoom, 'Room')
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
    const uploads = watchUploads()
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
    expect(await storage.store.getMeta(binding.documentId)).toMatchObject({
      syncStatus: 'conflict'
    })
  })

  test('replaces what a save it made while catching up conflicts with', async () => {
    const inRoom = await openWindow()
    const uploads = watchUploads()
    const listing = holdNextListing()
    setOnline(false)
    const relay = joinAsSaver(inRoom)
    await listing.reached
    // A save made while the saver catches up, offline, conflicts once it is online.
    await editAndSave(inRoom, 'Room')
    listing.release()
    await relay
    storage.provider.saveElsewhere(binding.documentId, new Uint8Array([9]))
    setOnline(true)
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
    expect(await storage.store.getMeta(binding.documentId)).toMatchObject({
      syncStatus: 'conflict'
    })
  })
})
