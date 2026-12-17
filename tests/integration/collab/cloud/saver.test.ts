import 'fake-indexeddb/auto'
import { afterEach, describe, expect, spyOn, test } from 'bun:test'

import { createDeferred } from '@open-pencil/std/async'

import { isRoomOwnConflict, roomSavesOf } from '@/app/cloud/rooms/saver'
import type { EditorStore } from '@/app/editor/session'
import * as sync from '@/app/storage/sync'
import { readStorageConflict } from '@/app/storage/sync'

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
  test('keeps a save it started during the listing as the room’s', async () => {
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
