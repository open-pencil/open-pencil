import 'fake-indexeddb/auto'
import { afterEach, describe, expect, spyOn, test } from 'bun:test'

import { openRoom, runCleanups, startRelay, until } from '#tests/helpers/collab/cloud'
import { drainStorageSync as drain } from '#tests/helpers/storage/revisions'
import { binding, framesIn, setOnline, useStorageWindows } from '#tests/helpers/storage/windows'

const storage = useStorageWindows()
const { openWindow, editAndSave } = storage

afterEach(runCleanups)

describe('a Cloud room’s saver and a save made outside the room on its device', () => {
  // Settling a conflict replaces with whichever save waits first, which the room may not hold.
  test.failing(
    'leaves the conflict of the save the room does not hold for the person',
    async () => {
      const outside = await openWindow()
      const inRoom = await openWindow()
      // Every revision the provider stores, as its frames.
      const stores: string[][] = []
      const put = storage.provider.adapter.putDocument.bind(storage.provider.adapter)
      spyOn(storage.provider.adapter, 'putDocument').mockImplementation(async (...args) => {
        const written = await put(...args)
        stores.push(await framesIn([...args[1]]))
        return written
      })

      // A tab outside the room saves offline; a collaborator stores a revision meanwhile.
      setOnline(false)
      await editAndSave(outside, 'Outside')
      storage.provider.saveElsewhere(binding.documentId, new Uint8Array([9]))
      setOnline(true)
      await drain()
      expect(await storage.store.getMeta(binding.documentId)).toMatchObject({
        syncStatus: 'conflict'
      })

      // The other tab joins the document's room, saves for it, and saves a checkpoint.
      const relay = await startRelay()
      const room = openRoom(relay, inRoom, { documentId: binding.documentId, name: 'Grace' })
      await until(() => room.session.roomHasDocument() && inRoom.state.autosaveEnabled)
      await editAndSave(inRoom, 'Room')
      for (let round = 0; round < 3; round++) await drain()

      // The save made outside the room never becomes the stored version without the person.
      expect(stores).not.toContainEqual(['Outside'])
    }
  )
})
