import 'fake-indexeddb/auto'
import { afterEach, describe, expect, spyOn, test } from 'bun:test'

import { createDeferred } from '@open-pencil/std/async'

import type { EditorStore } from '@/app/editor/session'
import { readStorageConflict, takeStoredVersion } from '@/app/storage/sync'

import { openRoom, runCleanups, startRelay, until } from '#tests/helpers/collab/cloud'
import { drainStorageSync as drain, offeredConflict } from '#tests/helpers/storage/revisions'
import { binding, setOnline, useStorageWindows } from '#tests/helpers/storage/windows'

const storage = useStorageWindows()
const { openWindow } = storage

afterEach(runCleanups)

/** An edit in `store`'s room, which its next save holds. */
function editRoom(store: EditorStore, name: string) {
  const page = store.graph.getPages()[0]
  if (!page) throw new Error('Expected a page')
  store.graph.createNode('FRAME', page.id, { name })
  store.markDocumentChanged()
}

describe('a room’s checkpoint that conflicts', () => {
  test('leaves the room’s edits unsaved when another window takes the stored version', async () => {
    const inRoom = await openWindow()
    // The saver checks the room is current before it replaces; that check waits here.
    const current = createDeferred<boolean>()
    let checking = false
    const room = openRoom(await startRelay(), inRoom, {
      documentId: binding.documentId,
      name: 'Grace',
      roomIsCurrent: () => (checking ? current.promise : Promise.resolve(true))
    })
    await until(() => room.session.roomHasDocument() && inRoom.state.autosaveEnabled)
    await inRoom.saveFigFile()
    await drain()
    checking = true
    // Someone stores a newer revision, and the room's checkpoint of its edits conflicts with it.
    storage.provider.saveElsewhere(binding.documentId, new Uint8Array(storage.stored()))
    editRoom(inRoom, 'Room')
    // The room says the edit is unsaved after the task, and the tab takes that as a change of its
    // own; once it has, one save holds everything.
    await until(() => room.session.saves.unsaved())
    expect(await inRoom.saveFigFile()).toBe(true)
    expect(inRoom.hasUnsavedChanges()).toBe(false)
    await drain()
    expect(await readStorageConflict(binding.documentId)).not.toBeNull()
    expect(room.session.saves.unsaved()).toBe(true)

    // Another window takes the stored version before the saver replaces it.
    await takeStoredVersion(binding.documentId, await offeredConflict(binding.documentId))
    await drain()

    expect(room.session.saves.unsaved()).toBe(true)
    current.resolve(false)
  })
})

describe('a room’s saver catching up with the server', () => {
  test('tells the room a save that landed meanwhile is saved once it uploads', async () => {
    const inRoom = await openWindow()
    // The saver reads the server's latest revision as it is elected; the answer waits.
    const listed = createDeferred<undefined>()
    const answer = createDeferred<undefined>()
    const list = storage.provider.adapter.listDocuments.bind(storage.provider.adapter)
    let answered: Promise<unknown> = Promise.resolve()
    spyOn(storage.provider.adapter, 'listDocuments').mockImplementationOnce(() => {
      listed.resolve(undefined)
      const answering = (async () => {
        await answer.promise
        return list()
      })()
      answered = answering
      return answering
    })
    const room = openRoom(await startRelay(), inRoom, {
      documentId: binding.documentId,
      name: 'Grace'
    })
    await listed.promise
    // An edit is saved while the answer waits, and uploads only once the saver has caught up.
    setOnline(false)
    editRoom(inRoom, 'Room')
    await until(() => room.session.saves.unsaved())
    expect(await inRoom.saveFigFile()).toBe(true)
    answer.resolve(undefined)
    await answered
    setOnline(true)
    await drain()

    await until(() => !room.session.saves.unsaved())
  })
})

describe('a room’s checkpoint set aside by another window’s save', () => {
  test('tells the room its edits are saved once it uploads, while the other save conflicts', async () => {
    const inRoom = await openWindow()
    const outside = await openWindow()
    const room = openRoom(await startRelay(), inRoom, {
      documentId: binding.documentId,
      name: 'Grace'
    })
    await until(() => room.session.roomHasDocument() && inRoom.state.autosaveEnabled)
    setOnline(false)
    editRoom(inRoom, 'Room')
    await until(() => room.session.saves.unsaved())
    expect(await inRoom.saveFigFile()).toBe(true)
    // Another window's save, made from other content, takes the copy and sets the room's aside.
    editRoom(outside, 'Outside')
    expect(await outside.saveFigFile()).toBe(true)

    // The room's checkpoint uploads, and the other window's save then conflicts with it.
    setOnline(true)
    await drain()
    expect(await readStorageConflict(binding.documentId)).toMatchObject({
      revision: outside.getStorageSaveBase()?.localRevision
    })

    await until(() => !room.session.saves.unsaved())
  })
})
