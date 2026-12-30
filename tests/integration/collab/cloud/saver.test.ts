import 'fake-indexeddb/auto'
import { afterEach, describe, expect, spyOn, test } from 'bun:test'

import { createDeferred } from '@open-pencil/std/async'

import { conflictChoices, resolveCloudConflict } from '@/app/cloud/documents/conflict'
import { isRoomOwnConflict, roomSavesOf } from '@/app/cloud/rooms/saver'
import type { EditorStore } from '@/app/editor/session'
import * as sync from '@/app/storage/sync'
import { getOutbox, readStorageConflict } from '@/app/storage/sync'
import { relayStorageWorkspaceEventsForTests } from '@/app/storage/workspace/events'

import { cleanups, openRoom, runCleanups, startRelay, until } from '#tests/helpers/collab/cloud'
import {
  holdNextCopyWrite,
  holdNextListing,
  isElected,
  joinAsSaver,
  joinFirstEditor,
  settle,
  watchUploads
} from '#tests/helpers/collab/saver'
import { pairedRelays } from '#tests/helpers/storage/relay'
import { drainStorageSync as drain, offeredConflict } from '#tests/helpers/storage/revisions'
import { binding, setOnline, useStorageWindows } from '#tests/helpers/storage/windows'

const storage = useStorageWindows()
const { openWindow, local, queued } = storage

afterEach(runCleanups)

/** An edit in `store`'s room, which its next save holds. */
function editRoom(store: EditorStore, name: string) {
  const page = store.graph.getPages()[0]
  if (!page) throw new Error('Expected a page')
  store.graph.createNode('FRAME', page.id, { name })
  store.markDocumentChanged()
}

describe('a room’s saver demoted while its save is written', () => {
  test('drops that save with the room’s others, and saves the room again once re-elected', async () => {
    const inRoom = await openWindow()
    const uploads = watchUploads(storage.provider)
    const relay = await joinAsSaver(inRoom)
    // What the tab saves as it joins has landed before the test's own save.
    await inRoom.whenSavesSettled()
    const write = holdNextCopyWrite(storage.store)
    editRoom(inRoom, 'Room')
    const saving = inRoom.saveFigFile()
    await write.reached

    // Another editor saves for the room while the write is on its way, and a newer revision is
    // stored elsewhere before it lands.
    const first = joinFirstEditor(relay)
    await until(() => !inRoom.state.autosaveEnabled)
    storage.provider.saveElsewhere(binding.documentId, new Uint8Array([9]))
    write.release()
    await saving
    await settle()
    expect(await queued()).toBe(0)

    // The other editor leaves, and this tab saves the room's document again.
    await first.leave()
    await until(() => inRoom.state.autosaveEnabled)
    editRoom(inRoom, 'Checkpoint')
    expect(await inRoom.saveFigFile()).toBe(true)
    await settle()

    expect(await readStorageConflict(binding.documentId)).toBeNull()
    expect(uploads.stores.at(-1)).toEqual(await local())
    expect(await queued()).toBe(0)
  })

  test('keeps a save that lands once it saves for the room again', async () => {
    const inRoom = await openWindow()
    const uploads = watchUploads(storage.provider)
    const relay = await joinAsSaver(inRoom)
    // What the tab saves as it joins has landed before the test's own save.
    await inRoom.whenSavesSettled()
    setOnline(false)
    const write = holdNextCopyWrite(storage.store)
    editRoom(inRoom, 'Room')
    const saving = inRoom.saveFigFile()
    await write.reached

    // Demoted, and saving for the room again before the save lands.
    const first = joinFirstEditor(relay)
    await until(() => !inRoom.state.autosaveEnabled)
    await first.leave()
    await until(() => inRoom.state.autosaveEnabled)
    write.release()
    await saving
    await inRoom.whenSavesSettled()
    setOnline(true)
    await settle()

    // The save is the new tenure's, which uploads it as the room's.
    expect(await readStorageConflict(binding.documentId)).toBeNull()
    expect(uploads.stores.at(-1)).toEqual(await local())
    expect(await queued()).toBe(0)
  })

  test('drops a save that lands once it was demoted again, with that tenure’s saves', async () => {
    const inRoom = await openWindow()
    const relay = await joinAsSaver(inRoom)
    // What the tab saves as it joins has landed before the test's own save.
    await inRoom.whenSavesSettled()
    setOnline(false)
    const write = holdNextCopyWrite(storage.store)
    editRoom(inRoom, 'Room')
    const saving = inRoom.saveFigFile()
    await write.reached

    // Demoted, saving for the room again and saving, then demoted again, before the save lands.
    const first = joinFirstEditor(relay)
    await until(() => !inRoom.state.autosaveEnabled)
    await first.leave()
    await until(() => inRoom.state.autosaveEnabled)
    editRoom(inRoom, 'Again')
    // Saves run one at a time, so this one waits behind the first.
    const again = inRoom.saveFigFile()
    joinFirstEditor(relay, 2)
    await until(() => !inRoom.state.autosaveEnabled)
    write.release()
    await saving
    await again
    await inRoom.whenSavesSettled()
    await settle()

    // The other editor saves for the room, which holds every edit; nothing of this tab waits.
    expect(await queued()).toBe(0)
    expect(storage.provider.writes).toEqual([])
  })
})

describe('a tab that joins its room without saving for it', () => {
  test('keeps the upload of a save made before it joined', async () => {
    const outside = await openWindow()
    setOnline(false)
    const write = holdNextCopyWrite(storage.store)
    editRoom(outside, 'Outside')
    const saving = outside.saveFigFile()
    await write.reached
    const drops = spyOn(sync, 'dropCanvasSaves')

    // The tab joins the room to view it, so its first decision, as it opens, is not to save.
    const relay = await startRelay()
    openRoom(relay, outside, { documentId: binding.documentId, name: 'Ben', permission: 'view' })
    write.release()
    await saving
    // What the tab's first decision drops, it starts once the save lands, before this resumes.
    await outside.whenSavesSettled()
    await Promise.all(drops.mock.results.map((result) => result.value))

    expect(await queued()).toBe(1)
  })
})

describe('a save on its way as a tab joins its room', () => {
  test('stays queued when the tab saves for the room and is then demoted', async () => {
    const outside = await openWindow()
    setOnline(false)
    const write = holdNextCopyWrite(storage.store)
    editRoom(outside, 'Outside')
    const saving = outside.saveFigFile()
    await write.reached
    const drops = spyOn(sync, 'dropCanvasSaves')

    // The tab joins alone and saves for the room, then an editor who saves first joins.
    const relay = await startRelay()
    const room = openRoom(relay, outside, { documentId: binding.documentId, name: 'Grace' })
    await until(() => isElected(room))
    joinFirstEditor(relay)
    await until(() => !isElected(room))
    write.release()
    await saving
    await outside.whenSavesSettled()
    await Promise.all(drops.mock.results.map((result) => result.value))

    expect(await queued()).toBe(1)
  })

  test('is not the room’s save when the tab saves for the room, and waits for the person', async () => {
    const outside = await openWindow()
    setOnline(false)
    const write = holdNextCopyWrite(storage.store)
    editRoom(outside, 'Outside')
    const saving = outside.saveFigFile()
    await write.reached
    storage.provider.saveElsewhere(binding.documentId, new Uint8Array([9]))

    const relay = await startRelay()
    const room = openRoom(relay, outside, { documentId: binding.documentId, name: 'Grace' })
    await until(() => room.session.roomHasDocument() && isElected(room))
    write.release()
    await saving
    const revision = outside.getStorageSaveBase()?.localRevision
    if (revision == null) throw new Error('Expected the save to land')
    await outside.whenSavesSettled()
    setOnline(true)
    await settle()

    expect(roomSavesOf(outside).has(revision)).toBe(false)
    expect(await readStorageConflict(binding.documentId)).toMatchObject({ revision })
    expect(isRoomOwnConflict(binding.documentId, { revision, conflictRevision: 'r2' })).toBe(false)
  })

  test('saves nothing on its own for the room until it lands', async () => {
    const outside = await openWindow()
    const write = holdNextCopyWrite(storage.store)
    editRoom(outside, 'Outside')
    const saving = outside.saveFigFile()
    await write.reached

    const relay = await startRelay()
    const room = openRoom(relay, outside, { documentId: binding.documentId, name: 'Grace' })
    await until(() => room.session.roomHasDocument() && isElected(room))
    // Elected, the tab still waits for the earlier save before it autosaves for the room.
    expect(outside.state.autosaveEnabled).toBe(false)
    write.release()
    await saving

    await until(() => outside.state.autosaveEnabled)
  })

  test('starts no room save when asked to upload before it lands', async () => {
    const outside = await openWindow()
    const write = holdNextCopyWrite(storage.store)
    editRoom(outside, 'Outside')
    const saving = outside.saveFigFile()
    await write.reached

    const relay = await startRelay()
    const room = openRoom(relay, outside, { documentId: binding.documentId, name: 'Grace' })
    await until(() => room.session.roomHasDocument())
    editRoom(outside, 'Room')
    // Asked while the earlier save is still being written, the tab does not upload for the room.
    const uploaded = room.upload()
    write.release()
    await saving
    // Once it has landed, the tab saves the room's edits itself, as the room's save.
    await until(() => !outside.hasUnsavedChanges())
    await outside.whenSavesSettled()
    await settle()

    expect(await uploaded).toBe(false)
    const revision = outside.getStorageSaveBase()?.localRevision
    if (revision == null) throw new Error('Expected the room’s edits to be saved')
    expect(roomSavesOf(outside).has(revision)).toBe(true)
  })
})

describe('a room’s saver demoted while it settles a conflict', () => {
  test('leaves the conflict for the room’s new saver', async () => {
    const inRoom = await openWindow()
    // The room's check before the conflict is replaced waits, as a slow server's does.
    const check = createDeferred<boolean>()
    let checking = false
    let asked = false
    const relay = await joinAsSaver(inRoom, () => {
      if (!checking) return Promise.resolve(true)
      asked = true
      return check.promise
    })
    await inRoom.whenSavesSettled()
    await settle()
    const replaces = spyOn(sync, 'replaceStoredVersion')
    checking = true
    storage.provider.saveElsewhere(binding.documentId, new Uint8Array([9]))
    editRoom(inRoom, 'Room')
    expect(await inRoom.saveFigFile()).toBe(true)
    await until(() => asked)
    expect(await readStorageConflict(binding.documentId)).not.toBeNull()

    // Another editor saves for the room, while a save of this tab is still being written.
    const write = holdNextCopyWrite(storage.store)
    editRoom(inRoom, 'Later')
    const saving = inRoom.saveFigFile()
    await write.reached
    joinFirstEditor(relay)
    await until(() => !inRoom.state.autosaveEnabled)
    check.resolve(true)
    await settle()

    expect(replaces).not.toHaveBeenCalled()
    write.release()
    await saving
  })
})

describe('a saver catching up with the server', () => {
  test('leaves a save written before the tab shared the document into the empty room to the person', async () => {
    const inRoom = await openWindow()
    const listing = holdNextListing(storage.provider)
    const joining = joinAsSaver(inRoom)
    await listing.reached
    const write = holdNextCopyWrite(storage.store)
    editRoom(inRoom, 'Room')
    const saving = inRoom.saveFigFile()
    await write.reached

    // The listing answers while the save is still being written, and the write lands after.
    listing.release()
    write.release()
    await saving
    await joining
    await inRoom.whenSavesSettled()

    const { revision } = await write.written
    expect(roomSavesOf(inRoom).has(revision)).toBe(false)
  })

  test('keeps a save it started during the listing as the room’s once it follows the room', async () => {
    const inRoom = await openWindow()
    const relay = await startRelay()
    const room = openRoom(relay, inRoom, { documentId: binding.documentId, name: 'Grace' })
    await until(() => room.session.roomHasDocument() && isElected(room))
    await inRoom.whenSavesSettled()
    await settle()
    // Another editor saves for the room for a while; the tab catches up again once it saves.
    const first = joinFirstEditor(relay)
    await until(() => !isElected(room))
    const listing = holdNextListing(storage.provider)
    await first.leave()
    await listing.reached
    expect(room.session.followsRoomDocument()).toBe(true)
    const write = holdNextCopyWrite(storage.store)
    editRoom(inRoom, 'Room')
    const saving = inRoom.saveFigFile()
    await write.reached

    // The listing answers while the save is still being written, and the write lands after.
    listing.release()
    write.release()
    await saving
    await inRoom.whenSavesSettled()

    const { revision } = await write.written
    expect(roomSavesOf(inRoom).has(revision)).toBe(true)
  })

  test('leaves a restore that lands while it reads the server', async () => {
    const inRoom = await openWindow()
    const uploads = watchUploads(storage.provider)
    const listing = holdNextListing(storage.provider)
    let restored = false
    const joining = joinAsSaver(inRoom, async () => !restored)
    await listing.reached
    editRoom(inRoom, 'Room')
    // The document is restored to another revision before the server answers.
    storage.provider.saveElsewhere(binding.documentId, new Uint8Array([9]))
    restored = true
    listing.release()
    await joining
    await inRoom.whenSavesSettled()
    await settle()

    expect(uploads.sent()).toBe(0)
    expect([...(storage.provider.documents.get(binding.documentId)?.bytes ?? [])]).toEqual([9])
  })
})

describe('a room save another window’s engine runs', () => {
  /** This window hears the others through a relay; returns the relay another window posts on. */
  function hearOtherWindows() {
    const [here, other] = pairedRelays(2)
    if (!here || !other) throw new Error('Expected two relays')
    relayStorageWorkspaceEventsForTests(here)
    cleanups.push(() => relayStorageWorkspaceEventsForTests(null))
    return other
  }

  /** A save the room's saver made, queued while offline. */
  async function queuedRoomSave() {
    const inRoom = await openWindow()
    const other = hearOtherWindows()
    const room = openRoom(await startRelay(), inRoom, {
      documentId: binding.documentId,
      name: 'Grace'
    })
    await until(() => room.session.roomHasDocument() && inRoom.state.autosaveEnabled)
    await inRoom.whenSavesSettled()
    await settle()
    setOnline(false)
    editRoom(inRoom, 'Room')
    expect(await inRoom.saveFigFile()).toBe(true)
    // The room then says the edit is unsaved, which the tab saves too, as autosave would.
    if (inRoom.hasUnsavedChanges()) expect(await inRoom.saveFigFile()).toBe(true)
    const [job] = await getOutbox().list()
    if (!job) throw new Error('Expected the room’s save to be queued')
    return { room, other, job }
  }

  test('is settled by its saver once the other window parks it on a conflict', async () => {
    const { other, job } = await queuedRoomSave()
    storage.provider.saveElsewhere(binding.documentId, new Uint8Array([9]))
    const stored = storage.provider.documents.get(binding.documentId)?.revision ?? null
    // The other window's engine meets the conflict and parks the save; only it hears so itself.
    await getOutbox().update({
      ...job,
      nextAttemptAt: Number.MAX_SAFE_INTEGER,
      conflict: { remoteRevision: stored }
    })
    setOnline(true)
    await settle()
    expect(await readStorageConflict(binding.documentId)).not.toBeNull()

    other.post({ ...binding, kind: 'changed' })
    await settle()

    expect(await readStorageConflict(binding.documentId)).toBeNull()
    expect([...(storage.provider.documents.get(binding.documentId)?.bytes ?? [])]).toEqual(
      await local()
    )
  })

  test('tells the room its edits are saved once the other window uploads it', async () => {
    const { other, job, room } = await queuedRoomSave()
    expect(room.session.saves.unsaved()).toBe(true)
    // The other window's engine uploads the save and finishes it; only it hears so itself.
    const bytes = await storage.store.readFig(binding.documentId)
    if (!bytes) throw new Error('Expected the copy')
    const base = storage.provider.documents.get(binding.documentId)?.revision ?? null
    const written = await storage.provider.adapter.putDocument(
      binding.documentId,
      bytes,
      { name: 'Design', updatedAt: '' },
      () => undefined,
      { baseRevision: base }
    )
    await storage.store.updateMeta(binding.documentId, {
      syncedRevision: job.revision,
      syncedRemoteRevision: written.revision,
      remoteRevision: written.revision,
      syncStatus: 'synced'
    })
    await getOutbox().remove(job.id)
    setOnline(true)
    await settle()
    expect(room.session.saves.unsaved()).toBe(true)

    other.post({ ...binding, kind: 'synced' })

    await until(() => !room.session.saves.unsaved())
  })
})

describe('a room’s save its demoted tab keeps queued behind another window’s conflict', () => {
  test('stays the room’s own for the choices, is not replaced on its own, and goes once settled', async () => {
    const outside = await openWindow()
    const inRoom = await openWindow()
    // Revisions stored elsewhere are the document as it opened, which a tab can show.
    const elsewhere = new Uint8Array(storage.stored())
    storage.provider.saveElsewhere(binding.documentId, elsewhere)
    setOnline(false)
    editRoom(outside, 'Outside')
    expect(await outside.saveFigFile()).toBe(true)
    setOnline(true)
    await drain()
    const relay = await startRelay()
    const room = openRoom(relay, inRoom, { documentId: binding.documentId, name: 'Grace' })
    await until(() => room.session.roomHasDocument() && inRoom.state.autosaveEnabled)
    await inRoom.whenSavesSettled()
    await settle()
    // The room's save takes the copy and sets the outside save aside, behind its conflict.
    setOnline(false)
    editRoom(inRoom, 'Room')
    expect(await inRoom.saveFigFile()).toBe(true)
    const roomSave = inRoom.getStorageSaveBase()?.localRevision
    if (roomSave == null) throw new Error('Expected the room’s save')

    // Another editor saves for the room; this tab keeps its save, which the copy holds, queued.
    const drops = spyOn(sync, 'dropCanvasSaves')
    joinFirstEditor(relay)
    await until(() => drops.mock.calls.length > 0)
    await Promise.all(drops.mock.results.map((result) => result.value))
    expect((await getOutbox().list()).map((job) => job.revision)).toContain(roomSave)
    expect(roomSavesOf(inRoom).has(roomSave)).toBe(true)

    // A revision is stored meanwhile, the outside save gives way, and the room's save conflicts.
    storage.provider.saveElsewhere(binding.documentId, elsewhere)
    setOnline(true)
    const replaces = spyOn(sync, 'replaceStoredVersion')
    await resolveCloudConflict(
      outside,
      'use-cloud',
      'Design (outside)',
      await offeredConflict(binding.documentId)
    )
    await settle()
    const offered = await offeredConflict(binding.documentId)
    expect(offered.revision).toBe(roomSave)
    expect(isRoomOwnConflict(binding.documentId, offered)).toBe(true)
    expect(conflictChoices(inRoom, offered)).toEqual(['keep-both', 'use-mine'])
    expect(replaces).not.toHaveBeenCalled()

    // The person replaces with it, and once it uploads it is no longer the room’s.
    await resolveCloudConflict(inRoom, 'use-mine', 'Design (room)', offered)
    await settle()
    expect(await queued()).toBe(0)
    expect(roomSavesOf(inRoom).has(roomSave)).toBe(false)
  })
})
