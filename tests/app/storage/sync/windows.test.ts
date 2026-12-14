import { afterEach, beforeAll, beforeEach, describe, expect, test } from 'bun:test'

import { exportFigFile } from '@open-pencil/core/io/formats/fig'
import { initCodec } from '@open-pencil/kiwi/fig/codec'
import { SceneGraph } from '@open-pencil/scene-graph'

import { createEditorStore, type EditorStore } from '@/app/editor/session'
import type { StorageDocumentBinding, StorageLocation } from '@/app/integrations/storage'
import type { LocalCanvasStore } from '@/app/storage/local-store'
import {
  getOutbox,
  keepBothVersions,
  replaceStoredVersion,
  takeStoredVersion
} from '@/app/storage/sync'
import { readStorageDocument } from '@/app/tabs/open/storage'

import {
  drainStorageSync as drain,
  installRevisionedStorage,
  resetRevisionedStorage,
  type RevisionedProvider
} from '#tests/helpers/storage/revisions'

const location: StorageLocation = {
  providerId: 'test-provider',
  profileId: 'server-a',
  containerId: 'workspace-1'
}
const binding: StorageDocumentBinding = { ...location, documentId: 'canvas-1' }

let store: LocalCanvasStore
let provider: RevisionedProvider
const windows: EditorStore[] = []

beforeAll(async () => {
  await initCodec()
})

beforeEach(async () => {
  ;({ store, provider } = installRevisionedStorage(location))
  provider.saveElsewhere(binding.documentId, await exportFigFile(new SceneGraph()))
})

afterEach(() => {
  for (const window of windows.splice(0)) window.dispose()
  setOnline(true)
  resetRevisionedStorage()
})

/** Whether the device is online, as the sync engine reads it from `navigator`. */
function setOnline(online: boolean) {
  Object.defineProperty(navigator, 'onLine', { configurable: true, get: () => online })
}

/** An editor window that opens the stored document as a tab does: listed, then read. */
async function openWindow(): Promise<EditorStore> {
  const window = createEditorStore(new SceneGraph())
  windows.push(window)
  const listed = await provider.adapter.listDocuments()
  const document = listed.find((candidate) => candidate.id === binding.documentId)
  if (!document) throw new Error('The document is not listed')
  const load = window.preparationController.begin({ kind: 'storage-open', subject: 'Design' })
  const content = await readStorageDocument(binding, { ...document, name: 'Design' }, load)
  load.complete()
  window.setStorageDocumentSource(binding, 'Design', content.base)
  return window
}

/** An edit in `window`, then a save, as autosave makes; the bytes it wrote to the device's copy. */
async function editAndSave(window: EditorStore, name: string): Promise<number[]> {
  window.graph.createNode('FRAME', window.state.currentPageId, { name, width: 10, height: 10 })
  window.markDocumentChanged()
  expect(await window.saveFigFile()).toBe(true)
  return [...((await store.readFig(binding.documentId)) ?? [])]
}

const stored = () => [...(provider.documents.get(binding.documentId)?.bytes ?? [])]
const bases = () => provider.writes.map((write) => write.base)

describe('two windows of one stored document', () => {
  test('a save from content another window has since replaced conflicts', async () => {
    const first = await openWindow()
    const second = await openWindow()

    const secondWork = await editAndSave(second, 'Second')
    await drain()
    expect(provider.documents.get(binding.documentId)?.revision).toBe('r2')
    const firstWork = await editAndSave(first, 'First')
    await drain()

    expect(bases()).toEqual(['r1', 'r1'])
    expect(await store.getMeta(binding.documentId)).toMatchObject({
      syncStatus: 'conflict',
      conflictRevision: 'r2'
    })
    expect(provider.documents.get(binding.documentId)?.revision).toBe('r2')
    expect(stored()).toEqual(secondWork)
    expect([...((await store.readFig(binding.documentId)) ?? [])]).toEqual(firstWork)
  })

  test('keeping both puts the stale window’s work in a copy beside the other window’s', async () => {
    const first = await openWindow()
    const second = await openWindow()
    const secondWork = await editAndSave(second, 'Second')
    await drain()
    const firstWork = await editAndSave(first, 'First')
    await drain()

    const copyId = await keepBothVersions(binding.documentId, 'Design (your copy)')
    await drain()

    expect(stored()).toEqual(secondWork)
    expect([...(provider.documents.get(copyId)?.bytes ?? [])]).toEqual(firstWork)
  })

  test('a window that takes the stored version saves on top of it', async () => {
    const first = await openWindow()
    const second = await openWindow()
    await editAndSave(second, 'Second')
    await drain()
    await editAndSave(first, 'First')
    await drain()

    const taken = await takeStoredVersion(binding.documentId)
    expect(taken.base).toMatchObject({ remoteRevision: 'r2' })
    // What reloading the tab with the taken bytes sets once they show.
    first.setStorageDocumentSource(binding, 'Design', taken.base)
    await editAndSave(first, 'First again')
    await drain()

    expect(bases()).toEqual(['r1', 'r1', 'r2'])
    expect(await store.getMeta(binding.documentId)).toMatchObject({
      syncStatus: 'synced',
      remoteRevision: 'r3'
    })
  })

  test('a save queued while another window’s upload is on its way keeps its own base', async () => {
    const first = await openWindow()
    const second = await openWindow()

    const held = provider.holdNextWrite()
    const saving = editAndSave(second, 'Second')
    await held.reached
    const secondWork = await saving
    // The second window's bytes are on their way; the first window's save lands in the copy.
    await editAndSave(first, 'First')
    held.release()
    await drain()

    expect(bases()).toEqual(['r1', 'r1'])
    expect(await store.getMeta(binding.documentId)).toMatchObject({
      syncStatus: 'conflict',
      conflictRevision: 'r2'
    })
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
    expect(provider.writes).toHaveLength(1)
    expect((await getOutbox().list()).map((job) => job.baseRevision)).toEqual(['r1'])

    setOnline(true)
    await drain()

    expect(bases()).toEqual(['r1', 'r1'])
    expect(await store.getMeta(binding.documentId)).toMatchObject({
      syncStatus: 'conflict',
      conflictRevision: 'r2'
    })
    expect(stored()).toEqual(secondWork)
    expect([...((await store.readFig(binding.documentId)) ?? [])]).toEqual(firstWork)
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
    const copy = await store.getMeta(binding.documentId)

    expect(copy?.syncStatus).toBe('pending')
    expect(second.getStorageSaveBase()).toEqual({
      localRevision: copy?.revision ?? null,
      remoteRevision: 'r1'
    })
    expect([...((await store.readFig(binding.documentId)) ?? [])]).toEqual(firstWork)
  })

  test('saves on top of it once it uploaded, without a conflict', async () => {
    const { second } = await openOverUnsentSave()
    setOnline(true)
    await drain()
    const secondWork = await editAndSave(second, 'Second')
    await drain()

    expect(bases()).toEqual(['r1', 'r2'])
    expect(stored()).toEqual(secondWork)
    expect(await store.getMeta(binding.documentId)).toMatchObject({ syncStatus: 'synced' })
  })

  test('replaces it before it uploaded, and the first window’s next save conflicts', async () => {
    const { first, second } = await openOverUnsentSave()
    const secondWork = await editAndSave(second, 'Second')
    setOnline(true)
    await drain()
    expect(bases()).toEqual(['r1'])
    expect(stored()).toEqual(secondWork)

    await editAndSave(first, 'First, more')
    await drain()

    expect(bases()).toEqual(['r1', 'r1'])
    expect(stored()).toEqual(secondWork)
    expect(await store.getMeta(binding.documentId)).toMatchObject({ syncStatus: 'conflict' })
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
    expect(await store.getMeta(binding.documentId)).toMatchObject({
      syncStatus: 'synced',
      remoteRevision: 'r3'
    })
  })

  test('builds a save made while its previous upload is on its way on that upload', async () => {
    const window = await openWindow()
    const held = provider.holdNextWrite()
    const saving = editAndSave(window, 'One')
    await held.reached
    await saving
    const latest = await editAndSave(window, 'Two')
    held.release()
    await drain()

    expect(bases()).toEqual(['r1', 'r2'])
    expect(stored()).toEqual(latest)
    expect(await store.getMeta(binding.documentId)).toMatchObject({ syncStatus: 'synced' })
  })
})

describe('a room’s saver', () => {
  test('replaces a revision its window’s content conflicts with, as it settles conflicts', async () => {
    const saver = await openWindow()
    provider.saveElsewhere(binding.documentId, new Uint8Array([9]))
    const roomWork = await editAndSave(saver, 'Room')
    await drain()
    expect(await store.getMeta(binding.documentId)).toMatchObject({ syncStatus: 'conflict' })

    await replaceStoredVersion(binding.documentId)
    await drain()

    expect(bases()).toEqual(['r1', 'r2'])
    expect(stored()).toEqual(roomWork)
    await editAndSave(saver, 'Room, more')
    await drain()
    expect(bases()).toEqual(['r1', 'r2', 'r3'])
    expect(await store.getMeta(binding.documentId)).toMatchObject({ syncStatus: 'synced' })
  })

  test('saves on the server’s latest revision once it catches up, whatever it opened', async () => {
    const saver = await openWindow()
    provider.saveElsewhere(binding.documentId, new Uint8Array([9]))
    // What catching up with the server leaves for a tab that becomes the saver.
    saver.setStorageSaveBase({ localRevision: null, remoteRevision: 'r2' })
    const roomWork = await editAndSave(saver, 'Room')
    await drain()

    expect(bases()).toEqual(['r2'])
    expect(stored()).toEqual(roomWork)
    expect(await store.getMeta(binding.documentId)).toMatchObject({ syncStatus: 'synced' })
  })
})
