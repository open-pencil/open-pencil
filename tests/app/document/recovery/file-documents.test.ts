import { afterEach, describe, expect, test, vi } from 'bun:test'

import { SceneGraph } from '@open-pencil/scene-graph'
import { createDeferred } from '@open-pencil/std/async'

import { createMemoryRecoveryStore } from '@/app/document/recovery/memory'
import { resetRecoveryStoreForTests } from '@/app/document/recovery/store'
import { createEditorStore, type EditorStore } from '@/app/editor/session'
import * as storageSync from '@/app/storage/sync/persist'

let store: EditorStore

/** A granted file the watcher can read; the test never writes to it. */
function fileHandle(modified = () => 1): FileSystemFileHandle {
  return {
    kind: 'file',
    name: 'Checkout.fig',
    getFile: async () => new File([new Uint8Array()], 'Checkout.fig', { lastModified: modified() })
  } as FileSystemFileHandle
}

async function editFileDocument(autosave: boolean, file = fileHandle()) {
  const recovery = createMemoryRecoveryStore()
  resetRecoveryStoreForTests(recovery)
  store = createEditorStore(new SceneGraph())
  store.setDocumentSource('Checkout.fig', 'fig', file)
  // Lets the file's time be read, without any timer.
  for (let step = 0; step < 20; step++) await Promise.resolve()
  store.state.autosaveEnabled = autosave
  store.markDocumentChanged()
  await store.persistRecoveryNow()
  return recovery
}

afterEach(() => {
  store.dispose()
  resetRecoveryStoreForTests()
})

describe('recovery of a document opened from a file', () => {
  test('keeps a copy of unsaved edits while autosave is off', async () => {
    const recovery = await editFileDocument(false)
    expect((await recovery.list()).map((copy) => copy.id)).toEqual([store.getRecoveryId()])
  })

  test('keeps with the copy the file and its time as the document read it', async () => {
    let modified = 1
    const file = fileHandle(() => modified)
    const recovery = await editFileDocument(false, file)
    // A change on disk after the document read the file is not what the copy holds.
    modified = 2
    store.markDocumentChanged()
    await store.persistRecoveryNow()
    expect((await recovery.list()).map((copy) => copy.source)).toEqual([
      { path: null, handle: file, modified: 1 }
    ])
  })

  test('keeps naming the file while a save elsewhere has not succeeded', async () => {
    const file = fileHandle()
    const recovery = await editFileDocument(false, file)
    const reached = createDeferred<undefined>()
    const upload = createDeferred<never>()
    const persist = vi.spyOn(storageSync, 'persistStorageCanvasLocally').mockImplementation(() => {
      reached.resolve(undefined)
      return upload.promise
    })
    const sources = async () => (await recovery.list()).map((copy) => copy.source)
    try {
      const toStorage = store.saveFigFileToStorage({ providerId: 'cloud', containerId: 'team' })
      await reached.promise
      store.markDocumentChanged()
      await store.persistRecoveryNow()
      expect(await sources()).toEqual([{ path: null, handle: file, modified: 1 }])
      upload.reject(new Error('The upload failed'))
      await expect(toStorage).rejects.toThrow('The upload failed')
    } finally {
      persist.mockRestore()
    }
    expect(await sources()).toEqual([{ path: null, handle: file, modified: 1 }])
  })

  test('leaves the edits to autosave while it is on', async () => {
    const recovery = await editFileDocument(true)
    expect(await recovery.list()).toEqual([])
  })
})
