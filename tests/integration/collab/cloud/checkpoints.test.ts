import 'fake-indexeddb/auto'
import { afterEach, describe, expect, test } from 'bun:test'

import { createDeferred } from '@open-pencil/std/async'

import type { EditorStore } from '@/app/editor/session'
import { readStorageConflict, takeStoredVersion } from '@/app/storage/sync'

import { openRoom, runCleanups, startRelay, until } from '#tests/helpers/collab/cloud'
import { drainStorageSync as drain, offeredConflict } from '#tests/helpers/storage/revisions'
import { binding, useStorageWindows } from '#tests/helpers/storage/windows'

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
    // The room says the edit is unsaved after the task, which the tab then saves, as autosave does.
    await until(() => room.session.saves.unsaved())
    for (let saves = 0; saves < 3 && inRoom.hasUnsavedChanges(); saves++) {
      expect(await inRoom.saveFigFile()).toBe(true)
    }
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
