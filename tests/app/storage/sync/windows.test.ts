import { afterEach, beforeAll, beforeEach, describe, expect, mock, spyOn, test } from 'bun:test'

import { exportFigFile, parseFigFile } from '@open-pencil/core/io/formats/fig'
import { initCodec } from '@open-pencil/kiwi/fig/codec'
import { SceneGraph } from '@open-pencil/scene-graph'

import { resolveCloudConflict } from '@/app/cloud/documents/conflict'
import { createEditorStore, type EditorStore } from '@/app/editor/session'
import type { StorageDocumentBinding, StorageLocation } from '@/app/integrations/storage'
import type { LocalCanvasStore } from '@/app/storage/local-store'
import {
  getOutbox,
  keepBothVersions,
  replaceStoredVersion,
  takeStoredVersion
} from '@/app/storage/sync'
import { deleteStoredDocument } from '@/app/storage/workspace/delete'
import * as show from '@/app/tabs/open/show'
import { readStorageDocument, reloadStorageDocumentInTab } from '@/app/tabs/open/storage'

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
  // A tab shows what it reloads without a canvas: the graph and its page go in, then its source.
  spyOn(show, 'showImportedGraph').mockImplementation(async (tab, graph, prepare) => {
    tab.replaceGraph(graph)
    await tab.loadPageNodes(tab.state.currentPageId)
    await prepare?.()
  })
  ;({ store, provider } = installRevisionedStorage(location))
  provider.saveElsewhere(binding.documentId, await exportFigFile(new SceneGraph()))
})

afterEach(() => {
  mock.restore()
  for (const window of windows.splice(0)) window.dispose()
  setOnline(true)
  resetRevisionedStorage()
})

/** Whether the device is online, as the sync engine reads it from `navigator`. */
function setOnline(online: boolean) {
  Object.defineProperty(navigator, 'onLine', { configurable: true, get: () => online })
}

/**
 * An editor window that opens the stored document as a tab does: listed, read, decoded, and then
 * bound to the document with the base the bytes came with.
 */
async function openWindow(): Promise<EditorStore> {
  const listed = await provider.adapter.listDocuments()
  const document = listed.find((candidate) => candidate.id === binding.documentId)
  if (!document) throw new Error('The document is not listed')
  const reading = createEditorStore(new SceneGraph())
  const load = reading.preparationController.begin({ kind: 'storage-open', subject: 'Design' })
  const content = await readStorageDocument(binding, { ...document, name: 'Design' }, load)
  load.complete()
  reading.dispose()
  const window = createEditorStore(await parseFigFile(content.bytes.slice().buffer))
  windows.push(window)
  window.setStorageDocumentSource(binding, 'Design', content.base)
  return window
}

/** The names of the frames on the first page of the `.fig` in `bytes`. */
async function framesIn(bytes: number[]): Promise<string[]> {
  const graph = await parseFigFile(new Uint8Array(bytes).buffer)
  const page = graph.getPages()[0]
  return page ? graph.getChildren(page.id).map((node) => node.name) : []
}

/** The names of the frames `window` shows on its page, which each save adds one of. */
function frameNames(window: EditorStore): string[] {
  return window.graph.getChildren(window.state.currentPageId).map((node) => node.name)
}

/** An edit in `window`, then a save, as autosave makes; the bytes it wrote to the device's copy. */
async function editAndSave(window: EditorStore, name: string): Promise<number[]> {
  window.graph.createNode('FRAME', window.state.currentPageId, { name, width: 10, height: 10 })
  window.markDocumentChanged()
  expect(await window.saveFigFile()).toBe(true)
  return [...((await store.readFig(binding.documentId)) ?? [])]
}

const stored = () => [...(provider.documents.get(binding.documentId)?.bytes ?? [])]
const local = async () => [...((await store.readFig(binding.documentId)) ?? [])]
const keptSaves = async () => (await store.listKeptSaves()).length
const queued = async () => (await getOutbox().list()).length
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

  test('taking the stored version leaves a tab that moved to another document as it is', async () => {
    const first = await openWindow()
    const second = await openWindow()
    await editAndSave(second, 'Second')
    await drain()
    await editAndSave(first, 'First')
    await drain()

    const held = provider.holdNextRead()
    const resolving = resolveCloudConflict(first, 'use-cloud', 'Design (copy)')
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
    const readFig = store.readFig.bind(store)
    // The first window saves and uploads between the second window's reads of the copy.
    spyOn(store, 'readFig').mockImplementationOnce(async (id) => {
      await editAndSave(first, 'First')
      await drain()
      return readFig(id)
    })
    const second = await openWindow()
    expect(frameNames(second)).toEqual(['First'])
    await editAndSave(second, 'Second')
    await drain()

    expect(bases()).toEqual(['r1', 'r2'])
    expect(await store.getMeta(binding.documentId)).toMatchObject({ syncStatus: 'synced' })
  })

  test('keeping both puts the stale window’s work in a copy beside the other window’s', async () => {
    const first = await openWindow()
    const second = await openWindow()
    const secondWork = await editAndSave(second, 'Second')
    await drain()
    const firstWork = await editAndSave(first, 'First')
    await drain()

    const { id: copyId } = await keepBothVersions(binding.documentId, 'Design (your copy)')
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
    await reloadStorageDocumentInTab(first, taken)
    expect(frameNames(first)).toEqual(['Second'])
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
    expect(await store.getMeta(binding.documentId)).toMatchObject({ syncStatus: 'conflict' })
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
    expect(await framesIn(stored())).toEqual(['First', 'Second'])
    expect(await store.getMeta(binding.documentId)).toMatchObject({ syncStatus: 'synced' })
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

describe('one window saving while an upload is on its way', () => {
  test('builds every save made meanwhile on that upload, however many follow', async () => {
    const window = await openWindow()
    const held = provider.holdNextWrite()
    const saving = editAndSave(window, 'One')
    await held.reached
    await saving
    await editAndSave(window, 'Two')
    const latest = await editAndSave(window, 'Three')
    held.release()
    await drain()

    expect(bases()).toEqual(['r1', 'r2'])
    expect(stored()).toEqual(latest)
    expect(await store.getMeta(binding.documentId)).toMatchObject({ syncStatus: 'synced' })
  })

  test('builds a save made after replacing, before the replacement uploads, on the replaced revision', async () => {
    const window = await openWindow()
    provider.saveElsewhere(binding.documentId, new Uint8Array([9]))
    await editAndSave(window, 'Mine')
    await drain()
    expect(await store.getMeta(binding.documentId)).toMatchObject({ syncStatus: 'conflict' })

    setOnline(false)
    await replaceStoredVersion(binding.documentId)
    const latest = await editAndSave(window, 'Mine, more')
    setOnline(true)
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

describe('saves from two windows that have not uploaded yet', () => {
  /** Both windows open the document, then save offline: the second window first, then the first. */
  async function saveOfflineInTurn() {
    const first = await openWindow()
    const second = await openWindow()
    setOnline(false)
    const secondWork = await editAndSave(second, 'Second')
    const firstWork = await editAndSave(first, 'First')
    return { first, second, secondWork, firstWork }
  }

  test('both upload in the order they were made, and the later one conflicts', async () => {
    const { secondWork, firstWork } = await saveOfflineInTurn()
    expect(await keptSaves()).toBe(1)
    expect(await queued()).toBe(2)

    setOnline(true)
    await drain()

    expect(bases()).toEqual(['r1', 'r1'])
    expect(stored()).toEqual(secondWork)
    expect(await local()).toEqual(firstWork)
    expect(await store.getMeta(binding.documentId)).toMatchObject({
      syncStatus: 'conflict',
      conflictRevision: 'r2'
    })
    expect(await keptSaves()).toBe(0)
  })

  test('a save made from a set-aside save replaces it, and the other window’s uploads first', async () => {
    const { second, firstWork } = await saveOfflineInTurn()
    const secondMore = await editAndSave(second, 'Second, more')
    expect(await keptSaves()).toBe(1)
    expect(await queued()).toBe(2)

    setOnline(true)
    await drain()

    expect(bases()).toEqual(['r1', 'r1'])
    expect(stored()).toEqual(firstWork)
    expect(await local()).toEqual(secondMore)
    expect(await framesIn(secondMore)).toEqual(['Second', 'Second, more'])
    expect(await store.getMeta(binding.documentId)).toMatchObject({ syncStatus: 'conflict' })
    expect(await keptSaves()).toBe(0)
  })

  test('one window’s saves made offline still collapse to one upload and keep nothing aside', async () => {
    const window = await openWindow()
    setOnline(false)
    await editAndSave(window, 'One')
    await editAndSave(window, 'Two')
    const latest = await editAndSave(window, 'Three')
    expect(await keptSaves()).toBe(0)
    expect(await queued()).toBe(1)

    setOnline(true)
    await drain()

    expect(bases()).toEqual(['r1'])
    expect(stored()).toEqual(latest)
    expect(await keptSaves()).toBe(0)
  })

  test('upload after a restart, and a save kept for a job that is gone is dropped', async () => {
    const { first, second, secondWork, firstWork } = await saveOfflineInTurn()
    // Another document's save, kept aside and uploaded, whose cleanup a crash cut short.
    await store.writeCanvas({
      ...location,
      id: 'canvas-2',
      name: 'Other',
      figBytes: new Uint8Array([4])
    })
    await store.keepSave('canvas-2', 1)
    await store.updateMeta('canvas-2', { syncedRevision: 1, syncedRemoteRevision: 'r9' })
    first.dispose()
    second.dispose()
    windows.splice(0)

    setOnline(true)
    await drain()

    expect(bases()).toEqual(['r1', 'r1'])
    expect(stored()).toEqual(secondWork)
    expect(await local()).toEqual(firstWork)
    expect(await keptSaves()).toBe(0)
  })

  test('a save set aside while the queue is being checked stays to upload', async () => {
    const first = await openWindow()
    const second = await openWindow()
    let secondWork: number[] = []
    const listKept = store.listKeptSaves.bind(store)
    // Both windows save after the sync engine read the queue, before it reads the kept saves.
    spyOn(store, 'listKeptSaves').mockImplementationOnce(async () => {
      secondWork = await editAndSave(second, 'Second')
      await editAndSave(first, 'First')
      return listKept()
    })

    await drain()

    expect(bases()).toEqual(['r1', 'r1'])
    expect(stored()).toEqual(secondWork)
    expect(await store.getMeta(binding.documentId)).toMatchObject({ syncStatus: 'conflict' })
    expect(await keptSaves()).toBe(0)
  })

  test('deleting the document drops its queued saves and what was kept of them', async () => {
    await saveOfflineInTurn()
    await deleteStoredDocument({ id: binding.documentId, name: 'Design', updatedAt: '' }, location)

    setOnline(true)
    await drain()

    expect(provider.documents.has(binding.documentId)).toBe(false)
    expect(provider.writes).toEqual([])
    expect(await queued()).toBe(0)
    expect(await keptSaves()).toBe(0)
  })
})

describe('resolving a conflict with another window’s save waiting behind it', () => {
  /**
   * The document moved on elsewhere while both windows saved offline: the second window's save
   * conflicts first, and the first window's waits behind it, set aside.
   */
  async function conflictWithSaveBehind() {
    const first = await openWindow()
    const second = await openWindow()
    provider.saveElsewhere(binding.documentId, new Uint8Array([9]))
    setOnline(false)
    const secondWork = await editAndSave(second, 'Second')
    const firstWork = await editAndSave(first, 'First')
    setOnline(true)
    await drain()
    expect(bases()).toEqual(['r1'])
    expect(await store.getMeta(binding.documentId)).toMatchObject({ syncStatus: 'conflict' })
    expect(await queued()).toBe(2)
    return { first, second, secondWork, firstWork }
  }

  test('keeping both moves only the tab whose save the copy holds', async () => {
    const { first, second, secondWork, firstWork } = await conflictWithSaveBehind()

    await resolveCloudConflict(first, 'keep-both', 'Design (copy)')
    // The copy holds the second window's save: the first window stays with its own waiting save.
    expect(first.getStorageBinding()).toBe(binding)
    expect(frameNames(first)).toEqual(['First'])
    await drain()
    const copyId = [...provider.documents.keys()].find((id) => id !== binding.documentId)
    expect([...(provider.documents.get(copyId ?? '')?.bytes ?? [])]).toEqual(secondWork)
    expect(await local()).toEqual(firstWork)
    expect(await store.getMeta(binding.documentId)).toMatchObject({ syncStatus: 'conflict' })

    await resolveCloudConflict(first, 'keep-both', 'Design (first copy)')
    // Now the copy holds the first window's own save, and its tab goes on in it.
    const moved = first.getStorageBinding()
    expect(moved?.documentId).not.toBe(binding.documentId)
    expect(frameNames(first)).toEqual(['First'])
    await editAndSave(first, 'First, in the copy')
    await drain()
    expect(
      await framesIn([...(provider.documents.get(moved?.documentId ?? '')?.bytes ?? [])])
    ).toEqual(['First', 'First, in the copy'])
    expect(second.getStorageBinding()).toBe(binding)
    expect(await keptSaves()).toBe(0)
  })

  test('a save from other content leaves the conflict in front of it to resolve', async () => {
    const first = await openWindow()
    const second = await openWindow()
    provider.saveElsewhere(binding.documentId, new Uint8Array([9]))
    const secondWork = await editAndSave(second, 'Second')
    await drain()
    const firstWork = await editAndSave(first, 'First')
    await drain()

    expect(await store.getMeta(binding.documentId)).toMatchObject({
      syncStatus: 'conflict',
      conflictRevision: 'r2'
    })
    await replaceStoredVersion(binding.documentId)
    await drain()

    expect(bases()).toEqual(['r1', 'r2', 'r1'])
    expect(stored()).toEqual(secondWork)
    expect(await local()).toEqual(firstWork)
    expect(await store.getMeta(binding.documentId)).toMatchObject({
      syncStatus: 'conflict',
      conflictRevision: 'r3'
    })
    expect(await keptSaves()).toBe(0)
  })

  test('taking the stored version keeps a save another window makes while it downloads', async () => {
    const first = await openWindow()
    const second = await openWindow()
    provider.saveElsewhere(binding.documentId, new Uint8Array([9]))
    await editAndSave(second, 'Second')
    await drain()
    expect(await queued()).toBe(1)

    const held = provider.holdNextRead()
    const taking = takeStoredVersion(binding.documentId)
    await held.reached
    const firstWork = await editAndSave(first, 'First')
    held.release()
    await taking
    await drain()

    expect(bases()).toEqual(['r1', 'r1'])
    expect(await local()).toEqual(firstWork)
    expect(await store.getMeta(binding.documentId)).toMatchObject({ syncStatus: 'conflict' })
    expect(await queued()).toBe(1)
    expect(await keptSaves()).toBe(0)
  })

  test('keeping both copies the conflicting save, then the waiting one conflicts in turn', async () => {
    const { secondWork, firstWork } = await conflictWithSaveBehind()

    const { id: copyId } = await keepBothVersions(binding.documentId, 'Design (second window)')
    await drain()

    expect([...(provider.documents.get(copyId)?.bytes ?? [])]).toEqual(secondWork)
    expect(stored()).toEqual([9])
    expect(bases()).toEqual(['r1', null, 'r1'])
    expect(await store.getMeta(binding.documentId)).toMatchObject({ syncStatus: 'conflict' })
    expect(await local()).toEqual(firstWork)

    const { id: anotherId } = await keepBothVersions(binding.documentId, 'Design (first window)')
    await drain()

    expect([...(provider.documents.get(anotherId)?.bytes ?? [])]).toEqual(firstWork)
    expect(stored()).toEqual([9])
    expect(await queued()).toBe(0)
    expect(await keptSaves()).toBe(0)
  })

  test('taking the stored version drops only the conflicting save', async () => {
    const { firstWork } = await conflictWithSaveBehind()

    const taken = await takeStoredVersion(binding.documentId)
    expect(taken.base).toEqual({ localRevision: null, remoteRevision: 'r2' })
    expect([...taken.bytes]).toEqual([9])
    await drain()

    expect(bases()).toEqual(['r1', 'r1'])
    expect(await store.getMeta(binding.documentId)).toMatchObject({ syncStatus: 'conflict' })
    expect(await local()).toEqual(firstWork)
    expect(await keptSaves()).toBe(0)

    await takeStoredVersion(binding.documentId)
    await drain()

    expect(stored()).toEqual([9])
    expect(await local()).toEqual([9])
    expect(await store.getMeta(binding.documentId)).toMatchObject({ syncStatus: 'synced' })
    expect(await queued()).toBe(0)
    expect(await keptSaves()).toBe(0)
  })

  test('replacing uploads the conflicting save, and the waiting one conflicts with it', async () => {
    const { secondWork, firstWork } = await conflictWithSaveBehind()

    await replaceStoredVersion(binding.documentId)
    await drain()

    expect(bases()).toEqual(['r1', 'r2', 'r1'])
    expect(await store.getMeta(binding.documentId)).toMatchObject({
      syncStatus: 'conflict',
      conflictRevision: 'r3'
    })
    expect(stored()).toEqual(secondWork)

    await replaceStoredVersion(binding.documentId)
    await drain()

    expect(bases()).toEqual(['r1', 'r2', 'r1', 'r3'])
    expect(stored()).toEqual(firstWork)
    expect(await store.getMeta(binding.documentId)).toMatchObject({ syncStatus: 'synced' })
    expect(await queued()).toBe(0)
    expect(await keptSaves()).toBe(0)
  })
})
