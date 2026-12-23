import 'fake-indexeddb/auto'
import { afterEach, beforeEach, describe, expect, spyOn, test } from 'bun:test'

import type { JoinCollabRoom } from '@open-pencil/collab'

import { cloudSyncState } from '@/app/cloud/documents/status'
import { leaveCloudRoom, openCloudDocumentRoom, stopWithTab } from '@/app/cloud/rooms/live'
import { leaveRoom } from '@/app/collab/rooms'
import type { EditorStore } from '@/app/editor/session'
import * as sync from '@/app/storage/sync'
import { getOutbox, readStorageConflict } from '@/app/storage/sync'

import {
  closeAfterTest,
  cloudRoomId,
  openRoom,
  runCleanups,
  startRelay,
  until,
  type Relay
} from '#tests/helpers/collab/cloud'
import { isElected, joinFirstEditor, settle, watchUploads } from '#tests/helpers/collab/saver'
import { drainStorageSync as drain } from '#tests/helpers/storage/revisions'
import { binding, setOnline, useStorageWindows } from '#tests/helpers/storage/windows'

const storage = useStorageWindows()
const { openWindow, editAndSave, local } = storage

/** Forgets this device's copy of the document's room, so each test's room starts empty here too. */
function forgetRoomCopy() {
  return new Promise((resolve) => {
    const request = indexedDB.deleteDatabase(`op-room-${cloudRoomId(binding.documentId)}`)
    request.onsuccess = resolve
    request.onerror = resolve
    request.onblocked = resolve
  })
}

beforeEach(forgetRoomCopy)
afterEach(async () => {
  await runCleanups()
  await forgetRoomCopy()
})

/** A relay this device cannot reach: the room never syncs. */
const unreachable: JoinCollabRoom = () => ({
  makeAction: () => [() => undefined, () => undefined],
  onPeerJoin: () => undefined,
  onPeerLeave: () => undefined,
  signalingConnected: () => false,
  discoveryMs: 0,
  media: null,
  leave: async () => undefined
})

/** An edit in `store`'s room, which its next save holds. */
function editRoom(store: EditorStore, name: string) {
  const page = store.graph.getPages()[0]
  if (!page) throw new Error('Expected a page')
  store.graph.createNode('FRAME', page.id, { name })
  store.markDocumentChanged()
}

/** `store` joins the document's live room on `relay`, as its tab does. */
function joinLive(relay: Relay, store: EditorStore) {
  const room = openRoom(relay, store, { documentId: binding.documentId, name: 'Grace' })
  stopWithTab(store, room)
  return room
}

/**
 * A tab saves its room's edit offline, and its room stops, as the tab closes, with the save still
 * queued; another editor's saver stores a newer revision meanwhile, and the save conflicts with it
 * once the device is online.
 */
async function saveOutlivedByRoom() {
  const relay = await startRelay()
  const first = await openWindow()
  const room = joinLive(relay, first)
  await until(() => room.session.roomHasDocument() && first.state.autosaveEnabled)
  await first.whenSavesSettled()
  await settle()
  setOnline(false)
  const logged = relay.rooms.get(`${binding.documentId}:0`)?.sequence ?? 0
  editRoom(first, 'Room')
  await until(() => room.session.saves.unsaved())
  expect(await first.saveFigFile()).toBe(true)
  const roomSave = first.getStorageSaveBase()?.localRevision
  if (roomSave == null) throw new Error('Expected the room’s save')
  // The relay has the edit before the tab's room stops.
  await until(() => (relay.rooms.get(`${binding.documentId}:0`)?.sequence ?? 0) > logged)
  leaveCloudRoom(first)
  storage.provider.saveElsewhere(binding.documentId, new Uint8Array(storage.stored()))
  setOnline(true)
  await drain()
  expect(await readStorageConflict(binding.documentId)).toMatchObject({ revision: roomSave })
  return { relay, roomSave }
}

/**
 * `store` joins the room on `relay` once more, as another tab of the document, and the room has
 * looked at the document's conflict once the relay synced it: whether it took the stored version.
 */
async function joinAndSettle(relay: Relay, store: EditorStore) {
  const reads = spyOn(sync, 'readRoomSaveConflict')
  const takes = spyOn(sync, 'takeStoredVersion')
  const room = joinLive(relay, store)
  await until(() => room.session.roomHasDocument() && reads.mock.calls.length > 0)
  await Promise.all(reads.mock.results.map((result) => result.value))
  await settle()
  return { took: takes.mock.calls.length > 0 }
}

/** Changes the room mark of queued save `revision` with `change`. */
async function changeMark(
  revision: number,
  change: (room: { id: string; edits: Record<string, number> }) => {
    id: string
    edits: Record<string, number>
  }
) {
  const job = (await getOutbox().list()).find((queued) => queued.revision === revision)
  if (!job?.room) throw new Error('Expected the room’s save to name its room')
  await getOutbox().update({ ...job, room: change(job.room) })
}

describe('a room’s save that outlived its tab’s room and conflicts', () => {
  test('gives way to the stored version once the room holds its edits', async () => {
    const { relay } = await saveOutlivedByRoom()
    const uploads = watchUploads(storage.provider)

    // Another tab of the document joins the room and saves for it.
    const second = await openWindow()
    const again = joinLive(relay, second)
    await until(() => again.session.roomHasDocument() && second.state.autosaveEnabled)
    // Its autosave saves the room's edits, which upload once nothing waits before them.
    await until(() => second.hasUnsavedChanges())
    expect(await second.saveFigFile()).toBe(true)
    await until(() => uploads.stores.length > 0)
    await settle()

    expect(await readStorageConflict(binding.documentId)).toBeNull()
    // The save that conflicted is not sent again over the newer revision: the room's edits are
    // stored on it, once.
    expect(storage.bases()).toEqual(['r1', 'r2'])
    expect(uploads.stores).toEqual([await local()])
    const meta = await storage.store.getMeta(binding.documentId)
    expect(cloudSyncState(meta, false, true, false)).not.toBe('conflict')
    expect(meta).toMatchObject({ syncStatus: 'synced' })
    expect(again.session.saves.unsaved()).toBe(false)
  })

  test('gives way once the room holds its edits when its tab did not save for the room', async () => {
    const relay = await startRelay()
    // Another editor saves for the room while the tab is in it.
    const editor = joinFirstEditor(relay)
    const first = await openWindow()
    const room = joinLive(relay, first)
    await until(
      () =>
        room.session.roomHasDocument() && !isElected(room) && room.session.peers.value.length > 0
    )
    await first.whenSavesSettled()
    await settle()
    setOnline(false)
    const logged = relay.rooms.get(`${binding.documentId}:0`)?.sequence ?? 0
    editRoom(first, 'Room')
    await until(() => (relay.rooms.get(`${binding.documentId}:0`)?.sequence ?? 0) > logged)
    // The tab saves as closing it does, and its room stops with the save still queued.
    expect(await first.saveFigFile()).toBe(true)
    const roomSave = first.getStorageSaveBase()?.localRevision
    leaveCloudRoom(first)
    await editor.leave()
    storage.provider.saveElsewhere(binding.documentId, new Uint8Array(storage.stored()))
    setOnline(true)
    await drain()
    expect(await readStorageConflict(binding.documentId)).toMatchObject({ revision: roomSave })
    const uploads = watchUploads(storage.provider)

    // Another tab of the document joins the room and saves for it.
    const second = await openWindow()
    const again = joinLive(relay, second)
    await until(() => again.session.roomHasDocument() && second.state.autosaveEnabled)
    await until(() => second.hasUnsavedChanges())
    expect(await second.saveFigFile()).toBe(true)
    await until(() => uploads.stores.length > 0)
    await settle()

    expect(await readStorageConflict(binding.documentId)).toBeNull()
    expect(storage.stored()).toEqual(await local())
  })

  test('waits for the person while the room lacks some of its edits', async () => {
    const { relay, roomSave } = await saveOutlivedByRoom()
    await changeMark(roomSave, (room) => ({
      ...room,
      edits: Object.fromEntries(Object.entries(room.edits).map(([client, n]) => [client, n + 1]))
    }))

    const { took } = await joinAndSettle(relay, await openWindow())

    expect(took).toBe(false)
    expect(await readStorageConflict(binding.documentId)).toMatchObject({ revision: roomSave })
  })

  test('waits for the person when it was made for another room', async () => {
    const { relay, roomSave } = await saveOutlivedByRoom()
    await changeMark(roomSave, (room) => ({ ...room, id: `cloud:${binding.documentId}:1` }))

    const { took } = await joinAndSettle(relay, await openWindow())

    expect(took).toBe(false)
    expect(await readStorageConflict(binding.documentId)).toMatchObject({ revision: roomSave })
  })

  test('waits for the person when it was made outside the room', async () => {
    const outside = await openWindow()
    setOnline(false)
    await editAndSave(outside, 'Outside')
    const outsideSave = outside.getStorageSaveBase()?.localRevision
    storage.provider.saveElsewhere(binding.documentId, new Uint8Array(storage.stored()))
    setOnline(true)
    await drain()
    const job = (await getOutbox().list()).find((queued) => queued.revision === outsideSave)
    expect(job?.room).toBeUndefined()

    const { took } = await joinAndSettle(await startRelay(), await openWindow())

    expect(took).toBe(false)
    expect(await readStorageConflict(binding.documentId)).toMatchObject({ revision: outsideSave })
  })

  test('waits for the person when its tab had left the room before the edit', async () => {
    const relay = await startRelay()
    const first = await openWindow()
    const room = joinLive(relay, first)
    await until(() => room.session.roomHasDocument() && first.state.autosaveEnabled)
    await first.whenSavesSettled()
    await settle()
    // The tab leaves its room, which no longer counts its edits, then edits and saves.
    leaveRoom(room.session)
    setOnline(false)
    editRoom(first, 'After leaving')
    expect(await first.saveFigFile()).toBe(true)
    leaveCloudRoom(first)
    storage.provider.saveElsewhere(binding.documentId, new Uint8Array(storage.stored()))
    setOnline(true)
    await drain()

    const { took } = await joinAndSettle(relay, await openWindow())

    expect(took).toBe(false)
    expect(await readStorageConflict(binding.documentId)).not.toBeNull()
  })

  test('waits for the person when its tab saved before it knew the room’s document', async () => {
    const relay = await startRelay()
    // Someone shares the document into its room, which this device keeps no copy of.
    const sharing = await openWindow()
    const shared = joinLive(relay, sharing)
    await until(() => shared.session.roomHasDocument() && sharing.state.autosaveEnabled)
    await sharing.whenSavesSettled()
    await settle()
    leaveCloudRoom(sharing)
    await forgetRoomCopy()

    // The tab joins the room while the relay is out of reach, edits, and saves, as closing does.
    const first = await openWindow()
    const room = openCloudDocumentRoom(first, {
      roomId: cloudRoomId(binding.documentId),
      transport: unreachable,
      permission: 'edit'
    })
    stopWithTab(first, room)
    closeAfterTest(room)
    await until(() => first.state.autosaveEnabled)
    expect(room.session.roomHasDocument()).toBe(false)
    setOnline(false)
    editRoom(first, 'Before the room')
    expect(await first.saveFigFile()).toBe(true)
    const save = first.getStorageSaveBase()?.localRevision
    leaveCloudRoom(first)
    storage.provider.saveElsewhere(binding.documentId, new Uint8Array(storage.stored()))
    setOnline(true)
    await drain()
    expect(await readStorageConflict(binding.documentId)).toMatchObject({ revision: save })

    const { took } = await joinAndSettle(relay, await openWindow())

    expect(took).toBe(false)
    expect(await readStorageConflict(binding.documentId)).toMatchObject({ revision: save })
  })
})
