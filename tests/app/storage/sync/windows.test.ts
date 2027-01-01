import { describe, expect, spyOn, test } from 'bun:test'

import * as fig from '@open-pencil/core/io/formats/fig'
import { createDeferred } from '@open-pencil/std/async'

import { resolveCloudConflict } from '@/app/cloud/documents/conflict'
import type { StorageDocumentBinding } from '@/app/integrations/storage'
import {
  getOutbox,
  keepBothVersions,
  readStorageConflict,
  replaceStoredVersion,
  takeStoredVersion
} from '@/app/storage/sync'
import { closeTab, getTabForStore } from '@/app/tabs'
import { openStorageDocumentInNewTab, reloadStorageDocumentInTab } from '@/app/tabs/open/storage'
import * as tabState from '@/app/tabs/state'

import { drainStorageSync as drain, offeredConflict } from '#tests/helpers/storage/revisions'
import {
  binding,
  frameNames,
  framesIn,
  location,
  setOnline,
  useStorageWindows
} from '#tests/helpers/storage/windows'

const storage = useStorageWindows()
const { openWindow, editAndSave, stored, local, bases } = storage

describe('two windows of one stored document', () => {
  test('a save from content another window has since replaced conflicts', async () => {
    const first = await openWindow()
    const second = await openWindow()

    const secondWork = await editAndSave(second, 'Second')
    await drain()
    expect(storage.provider.documents.get(binding.documentId)?.revision).toBe('r2')
    const firstWork = await editAndSave(first, 'First')
    await drain()

    expect(bases()).toEqual(['r1', 'r1'])
    expect(await readStorageConflict(binding.documentId)).toMatchObject({ conflictRevision: 'r2' })
    expect(storage.provider.documents.get(binding.documentId)?.revision).toBe('r2')
    expect(stored()).toEqual(secondWork)
    expect([...((await storage.store.readFig(binding.documentId)) ?? [])]).toEqual(firstWork)
  })

  test('taking the stored version leaves a tab that moved to another document as it is', async () => {
    const first = await openWindow()
    const second = await openWindow()
    await editAndSave(second, 'Second')
    await drain()
    await editAndSave(first, 'First')
    await drain()

    const held = storage.provider.holdNextRead()
    const resolving = resolveCloudConflict(
      first,
      'use-cloud',
      'Design (copy)',
      await offeredConflict(binding.documentId)
    )
    await held.reached
    const other: StorageDocumentBinding = { ...location, documentId: 'canvas-2' }
    first.setStorageDocumentSource(other, 'Other')
    held.release()
    await resolving

    expect(first.getStorageBinding()).toBe(other)
    expect(frameNames(first)).toEqual(['First'])
  })

  test('a window opening while another saves and uploads builds on the bytes it read', async () => {
    const first = await openWindow()
    const readFig = storage.store.readFig.bind(storage.store)
    // The first window saves and uploads between the second window's reads of the copy.
    spyOn(storage.store, 'readFig').mockImplementationOnce(async (id) => {
      await editAndSave(first, 'First')
      await drain()
      return readFig(id)
    })
    const second = await openWindow()
    expect(frameNames(second)).toEqual(['First'])
    await editAndSave(second, 'Second')
    await drain()

    expect(bases()).toEqual(['r1', 'r2'])
    expect(await storage.store.getMeta(binding.documentId)).toMatchObject({ syncStatus: 'synced' })
  })

  test('keeping both puts the stale window’s work in a copy beside the other window’s', async () => {
    const first = await openWindow()
    const second = await openWindow()
    const secondWork = await editAndSave(second, 'Second')
    await drain()
    const firstWork = await editAndSave(first, 'First')
    await drain()

    const { id: copyId } = await keepBothVersions(
      binding.documentId,
      'Design (your copy)',
      await offeredConflict(binding.documentId)
    )
    await drain()

    expect(stored()).toEqual(secondWork)
    expect([...(storage.provider.documents.get(copyId)?.bytes ?? [])]).toEqual(firstWork)
  })

  test('a window that takes the stored version saves on top of it', async () => {
    const first = await openWindow()
    const second = await openWindow()
    await editAndSave(second, 'Second')
    await drain()
    await editAndSave(first, 'First')
    await drain()

    const taken = await takeStoredVersion(
      binding.documentId,
      await offeredConflict(binding.documentId)
    )
    expect(taken.base).toMatchObject({ remoteRevision: 'r2' })
    await reloadStorageDocumentInTab(first, taken)
    expect(frameNames(first)).toEqual(['Second'])
    await editAndSave(first, 'First again')
    await drain()

    expect(bases()).toEqual(['r1', 'r1', 'r2'])
    expect(await storage.store.getMeta(binding.documentId)).toMatchObject({
      syncStatus: 'synced',
      remoteRevision: 'r3'
    })
  })

  test('a save queued while another window’s upload is on its way keeps its own base', async () => {
    const first = await openWindow()
    const second = await openWindow()

    const held = storage.provider.holdNextWrite()
    const saving = editAndSave(second, 'Second')
    await held.reached
    const secondWork = await saving
    // The second window's bytes are on their way; the first window's save lands in the copy.
    await editAndSave(first, 'First')
    held.release()
    await drain()

    expect(bases()).toEqual(['r1', 'r1'])
    expect(await readStorageConflict(binding.documentId)).toMatchObject({ conflictRevision: 'r2' })
    expect(stored()).toEqual(secondWork)
  })

  test('saves made offline over a revision another window replaced conflict on reconnecting', async () => {
    const first = await openWindow()
    const second = await openWindow()
    const secondWork = await editAndSave(second, 'Second')
    await drain()

    setOnline(false)
    await editAndSave(first, 'First')
    const firstWork = await editAndSave(first, 'First, more')
    expect(storage.provider.writes).toHaveLength(1)
    expect((await getOutbox().list()).map((job) => job.baseRevision)).toEqual(['r1'])

    setOnline(true)
    await drain()

    expect(bases()).toEqual(['r1', 'r1'])
    expect(await readStorageConflict(binding.documentId)).toMatchObject({ conflictRevision: 'r2' })
    expect(stored()).toEqual(secondWork)
    expect([...((await storage.store.readFig(binding.documentId)) ?? [])]).toEqual(firstWork)
  })
})

describe('a window opened over a stale window’s unsent save', () => {
  test('builds on the revision that save was made from, not the newer one stored since', async () => {
    const first = await openWindow()
    const second = await openWindow()
    const secondWork = await editAndSave(second, 'Second')
    await drain()
    setOnline(false)
    await editAndSave(first, 'First')

    const third = await openWindow()
    expect(frameNames(third)).toEqual(['First'])
    expect(third.getStorageSaveBase()).toMatchObject({ remoteRevision: 'r1' })
    await editAndSave(third, 'Third')
    setOnline(true)
    await drain()

    expect(bases()).toEqual(['r1', 'r1'])
    expect(stored()).toEqual(secondWork)
    expect(await readStorageConflict(binding.documentId)).not.toBeNull()
  })
})

describe('a window opened over another window’s unsent save', () => {
  /** The first window's save, still on this device, and the second window opened over it. */
  async function openOverUnsentSave() {
    const first = await openWindow()
    setOnline(false)
    const firstWork = await editAndSave(first, 'First')
    const second = await openWindow()
    return { first, second, firstWork }
  }

  test('shows that save, made from the revision the copy builds on', async () => {
    const { second, firstWork } = await openOverUnsentSave()
    expect(frameNames(second)).toEqual(['First'])
    const copy = await storage.store.getMeta(binding.documentId)

    expect(copy?.syncStatus).toBe('pending')
    expect(second.getStorageSaveBase()).toEqual({
      localRevision: copy?.revision ?? null,
      remoteRevision: 'r1'
    })
    expect([...((await storage.store.readFig(binding.documentId)) ?? [])]).toEqual(firstWork)
  })

  test('saves on top of it once it uploaded, without a conflict', async () => {
    const { second } = await openOverUnsentSave()
    setOnline(true)
    await drain()
    const secondWork = await editAndSave(second, 'Second')
    await drain()

    expect(bases()).toEqual(['r1', 'r2'])
    expect(stored()).toEqual(secondWork)
    expect(await framesIn(stored())).toEqual(['First', 'Second'])
    expect(await storage.store.getMeta(binding.documentId)).toMatchObject({ syncStatus: 'synced' })
  })

  test('replaces it before it uploaded, and the first window’s next save conflicts', async () => {
    const { first, second } = await openOverUnsentSave()
    const secondWork = await editAndSave(second, 'Second')
    setOnline(true)
    await drain()
    expect(bases()).toEqual(['r1'])
    expect(stored()).toEqual(secondWork)
    expect(await framesIn(stored())).toEqual(['First', 'Second'])

    await editAndSave(first, 'First, more')
    await drain()

    expect(bases()).toEqual(['r1', 'r1'])
    expect(stored()).toEqual(secondWork)
    expect(await readStorageConflict(binding.documentId)).not.toBeNull()
  })
})

describe('one window of a stored document', () => {
  test('uploads consecutive saves without a conflict, each on the one before', async () => {
    const window = await openWindow()
    await editAndSave(window, 'One')
    await drain()
    await editAndSave(window, 'Two')
    await drain()

    expect(bases()).toEqual(['r1', 'r2'])
    expect(window.getStorageSaveBase()).toMatchObject({ remoteRevision: 'r2' })
    expect(await storage.store.getMeta(binding.documentId)).toMatchObject({
      syncStatus: 'synced',
      remoteRevision: 'r3'
    })
  })

  test('builds a save made while its previous upload is on its way on that upload', async () => {
    const window = await openWindow()
    const held = storage.provider.holdNextWrite()
    const saving = editAndSave(window, 'One')
    await held.reached
    await saving
    const latest = await editAndSave(window, 'Two')
    held.release()
    await drain()

    expect(bases()).toEqual(['r1', 'r2'])
    expect(stored()).toEqual(latest)
    expect(await storage.store.getMeta(binding.documentId)).toMatchObject({ syncStatus: 'synced' })
  })
})

describe('one window saving while an upload is on its way', () => {
  test('builds every save made meanwhile on that upload, however many follow', async () => {
    const window = await openWindow()
    const held = storage.provider.holdNextWrite()
    const saving = editAndSave(window, 'One')
    await held.reached
    await saving
    await editAndSave(window, 'Two')
    const latest = await editAndSave(window, 'Three')
    held.release()
    await drain()

    expect(bases()).toEqual(['r1', 'r2'])
    expect(stored()).toEqual(latest)
    expect(await storage.store.getMeta(binding.documentId)).toMatchObject({ syncStatus: 'synced' })
  })

  test('builds a save made after replacing, before the replacement uploads, on the replaced revision', async () => {
    const window = await openWindow()
    storage.provider.saveElsewhere(binding.documentId, new Uint8Array([9]))
    await editAndSave(window, 'Mine')
    await drain()
    expect(await readStorageConflict(binding.documentId)).not.toBeNull()

    setOnline(false)
    await replaceStoredVersion(binding.documentId, await offeredConflict(binding.documentId))
    const latest = await editAndSave(window, 'Mine, more')
    setOnline(true)
    await drain()

    expect(bases()).toEqual(['r1', 'r2'])
    expect(stored()).toEqual(latest)
    expect(await storage.store.getMeta(binding.documentId)).toMatchObject({ syncStatus: 'synced' })
  })
})

describe('a room’s saver', () => {
  test('replaces a revision its window’s content conflicts with, as it settles conflicts', async () => {
    const saver = await openWindow()
    storage.provider.saveElsewhere(binding.documentId, new Uint8Array([9]))
    const roomWork = await editAndSave(saver, 'Room')
    await drain()
    expect(await readStorageConflict(binding.documentId)).not.toBeNull()

    await replaceStoredVersion(binding.documentId, await offeredConflict(binding.documentId))
    await drain()

    expect(bases()).toEqual(['r1', 'r2'])
    expect(stored()).toEqual(roomWork)
    await editAndSave(saver, 'Room, more')
    await drain()
    expect(bases()).toEqual(['r1', 'r2', 'r3'])
    expect(await storage.store.getMeta(binding.documentId)).toMatchObject({ syncStatus: 'synced' })
  })

  test('saves on the server’s latest revision once it catches up, whatever it opened', async () => {
    const saver = await openWindow()
    storage.provider.saveElsewhere(binding.documentId, new Uint8Array([9]))
    // What catching up with the server leaves for a tab that becomes the saver.
    saver.setStorageSaveBase({ localRevision: null, remoteRevision: 'r2' })
    const roomWork = await editAndSave(saver, 'Room')
    await drain()

    expect(bases()).toEqual(['r2'])
    expect(stored()).toEqual(roomWork)
    expect(await storage.store.getMeta(binding.documentId)).toMatchObject({ syncStatus: 'synced' })
  })
})

describe('a window opening a document another window saves meanwhile', () => {
  test('keeps that save rather than the version it downloaded', async () => {
    const saving = await openWindow()
    // A newer revision is stored from another device, so the next window to open downloads it.
    storage.provider.saveElsewhere(binding.documentId, new Uint8Array(stored()))
    const read = storage.provider.holdNextRead()
    const opening = openWindow()
    await read.reached
    // The other window saves while the download is on its way.
    setOnline(false)
    const saved = await editAndSave(saving, 'Saved')
    read.release()
    await opening
    setOnline(true)
    await drain()

    // It builds on the revision its window opened, so it conflicts with the newer one, kept.
    expect(await readStorageConflict(binding.documentId)).not.toBeNull()
    expect(await local()).toEqual(saved)
  })
})

describe('a window opening a document another window opens newer meanwhile', () => {
  /**
   * A window opens a listed revision and downloads it; before it keeps the download, a newer
   * revision is stored and another window opens it, keeping it as the copy, and then `meanwhile`.
   */
  async function openWhileAnotherOpensNewer(meanwhile?: () => Promise<unknown>) {
    const newer = await openWindow()
    newer.graph.createNode('FRAME', newer.state.currentPageId, { name: 'Newer' })
    storage.provider.saveElsewhere(binding.documentId, new Uint8Array(stored()))
    const downloaded = createDeferred<undefined>()
    const shown = createDeferred<undefined>()
    const getDocument = storage.provider.adapter.getDocument.bind(storage.provider.adapter)
    spyOn(storage.provider.adapter, 'getDocument').mockImplementationOnce(async (...args) => {
      const content = await getDocument(...args)
      downloaded.resolve(undefined)
      await shown.promise
      return content
    })
    const opening = openWindow()
    await downloaded.promise
    storage.provider.saveElsewhere(binding.documentId, await fig.exportFigFile(newer.graph))
    const other = await openWindow()
    await meanwhile?.()
    shown.resolve(undefined)
    return { other, opened: await opening }
  }

  test('shows that newer copy rather than the older version it downloaded', async () => {
    const { other, opened } = await openWhileAnotherOpensNewer()

    expect(frameNames(other)).toEqual(['Newer'])
    expect(frameNames(opened)).toEqual(['Newer'])
    expect(await framesIn(await local())).toEqual(['Newer'])
  })

  test('downloads again when that newer copy’s file was evicted since', async () => {
    const { opened } = await openWhileAnotherOpensNewer(() =>
      storage.store.clearFig(binding.documentId)
    )

    expect(frameNames(opened)).toEqual(['Newer'])
    expect(await framesIn(await local())).toEqual(['Newer'])
  })
})

test('a stored document opens without reading its bytes back from a File', async () => {
  const readFile = spyOn(fig, 'readFigFile')
  const [document] = await storage.provider.adapter.listDocuments()
  const store = await openStorageDocumentInNewTab(document, location)
  try {
    expect(store.getStorageBinding()?.documentId).toBe(document.id)
    expect(readFile).not.toHaveBeenCalled()
  } finally {
    const tab = getTabForStore(store)
    if (tab) await closeTab(tab.id)
  }
})

describe('a document that holds nothing yet, opened in two windows', () => {
  test('keeps both windows’ first saves, the later one conflicting', async () => {
    const fresh = { id: crypto.randomUUID(), name: 'Fresh', updatedAt: '', revision: null }
    const first = await openStorageDocumentInNewTab(fresh, location)
    // Another window of the app opens it too; this process has one list of tabs.
    spyOn(tabState, 'getTabsSnapshot').mockReturnValueOnce([])
    const second = await openStorageDocumentInNewTab(fresh, location)
    const opened = [first, second].map((store) => getTabForStore(store)?.id)
    setOnline(false)
    for (const [window, name] of [
      [first, 'First'],
      [second, 'Second']
    ] as const) {
      window.graph.createNode('FRAME', window.state.currentPageId, { name })
      window.markDocumentChanged()
      expect(await window.saveFigFile()).toBe(true)
    }
    setOnline(true)
    await drain()

    const storedFresh = storage.provider.documents.get(fresh.id)?.bytes ?? new Uint8Array()
    expect(await framesIn([...storedFresh])).toEqual(['First'])
    expect(await readStorageConflict(fresh.id)).not.toBeNull()
    for (const id of opened) if (id) await closeTab(id, 'discard')
  })
})
