import { afterEach, describe, expect, jest, test, vi } from 'bun:test'

import { exportFigFile, parseFigFile } from '@open-pencil/core/io/formats/fig'
import { initCodec } from '@open-pencil/kiwi/fig/codec'
import { SceneGraph } from '@open-pencil/scene-graph'
import { createDeferred } from '@open-pencil/std/async'
import { asDouble } from '@open-pencil/test-support/doubles'
import { libraryResourcesPastedTwice } from '@open-pencil/test-support/library'

import { autosaveFilesEnabled, setAutosaveFilesEnabled } from '@/app/document/autosave/preferences'
import * as saveTargets from '@/app/document/io/save/targets'
import * as sourceModified from '@/app/document/io/source/modified'
import * as documentWrite from '@/app/document/io/write'
import { createMemoryRecoveryStore } from '@/app/document/recovery/memory'
import { RECOVERY_COPY_TIMING } from '@/app/document/recovery/schedule'
import { resetRecoveryStoreForTests } from '@/app/document/recovery/store'
import { createEditorStore, type EditorStore } from '@/app/editor/session'
import * as storageSync from '@/app/storage/sync/persist'
import * as tauriEnv from '@/app/tauri/env'

import { settle } from '#tests/helpers/async'

const CLOUD = { providerId: 'cloud', containerId: 'workspace', documentId: 'document' }

let store: EditorStore

function storedDocument() {
  store = createEditorStore(new SceneGraph())
  store.setStorageDocumentSource(CLOUD, 'Untitled')
  return store
}

afterEach(() => store.dispose())

describe('renaming a document', () => {
  test('marks a stored document changed under its new name', () => {
    storedDocument().renameDocument('  Checkout ')
    expect(store.state.documentName).toBe('Checkout')
    expect(store.hasUnsavedChanges()).toBe(true)
  })

  test('leaves the document saved when the name stays the same or is blank', () => {
    storedDocument().renameDocument(' Untitled ')
    store.renameDocument('   ')
    expect(store.state.documentName).toBe('Untitled')
    expect(store.hasUnsavedChanges()).toBe(false)
  })

  test('keeps a read-only document as it is', () => {
    storedDocument().setReadOnly(true)
    store.renameDocument('Other')
    expect(store.state.documentName).toBe('Untitled')
    expect(store.hasUnsavedChanges()).toBe(false)
  })

  test('shows a new name for a file without calling it unsaved', () => {
    store = createEditorStore(new SceneGraph())
    store.markDocumentSaved()
    store.renameDocument('Checkout')
    expect(store.state.documentName).toBe('Checkout')
    expect(store.hasUnsavedChanges()).toBe(false)
  })
})

describe('opening a document', () => {
  test('opens a stored document saved', () => {
    expect(storedDocument().hasUnsavedChanges()).toBe(false)
  })

  // #2441: opening makes the extra copies the document's own, which its file lacks until saved.
  test('counts the library copies a 0.17 file held twice as a change to save', async () => {
    await initCodec()
    const saved = await exportFigFile(libraryResourcesPastedTwice())
    store = createEditorStore(await parseFigFile(saved.slice().buffer))
    store.setStorageDocumentSource(CLOUD, 'Nuxt UI v4')
    expect(store.hasUnsavedChanges()).toBe(true)
  })

  test('keeps an edit made after the document went in for saving', () => {
    store = createEditorStore(new SceneGraph())
    store.replaceGraph(new SceneGraph())
    store.recordEdit({ label: 'Add collection' }, () => store.graph.createCollection('Tokens'))
    store.setDocumentSource('page.html', 'html')
    expect(store.hasUnsavedChanges()).toBe(true)
  })

  test('opens a document with no edit since it went in saved', () => {
    store = createEditorStore(new SceneGraph())
    store.replaceGraph(new SceneGraph())
    store.setDocumentSource('page.html', 'html')
    expect(store.hasUnsavedChanges()).toBe(false)
  })
})

describe('a document a keeper keeps', () => {
  function keptDocument(keep: (file: File) => Promise<void>) {
    store = createEditorStore(new SceneGraph())
    store.setDocumentSource('design.fig', 'fig')
    store.setKeptDocumentSource({ keep })
    store.markDocumentChanged()
    return store
  }

  test('saves in place, handing the keeper the file, and counts once it answers', async () => {
    const received = createDeferred<File>()
    const answer = createDeferred<undefined>()
    keptDocument((file) => {
      received.resolve(file)
      return answer.promise
    })
    expect(store.hasWritableSource()).toBe(true)
    const saving = store.saveFigFile()
    const file = await received.promise
    expect(file.name).toBe('design.fig')
    expect(file.size).toBeGreaterThan(0)
    expect(store.hasUnsavedChanges()).toBe(true)
    answer.resolve(undefined)
    expect(await saving).toBe(true)
    expect(store.hasUnsavedChanges()).toBe(false)
  })

  test('stays unsaved when the keeper refuses the file', async () => {
    keptDocument(() => Promise.reject(new Error('Upload failed')))
    await expect(store.saveFigFile()).rejects.toThrow('Upload failed')
    expect(store.hasUnsavedChanges()).toBe(true)
  })

  test('is no longer kept once opened from a file', () => {
    keptDocument(() => Promise.resolve())
    store.setDocumentSource('other.fig', 'fig')
    expect(store.hasWritableSource()).toBe(false)
  })
})

describe('a save to storage that fails', () => {
  test('leaves the file a Save As chose meanwhile as the document’s target', async () => {
    const kept: File[] = []
    store = createEditorStore(new SceneGraph())
    store.setDocumentSource('design.fig', 'fig')
    store.setKeptDocumentSource({
      keep: async (file) => {
        kept.push(file)
      }
    })
    store.markDocumentChanged()

    const reached = createDeferred<undefined>()
    const upload = createDeferred<never>()
    const persist = vi.spyOn(storageSync, 'persistStorageCanvasLocally').mockImplementation(() => {
      reached.resolve(undefined)
      return upload.promise
    })
    const written: Uint8Array[] = []
    const chosen = asDouble<FileSystemFileHandle>({
      kind: 'file',
      name: 'copy.fig',
      getFile: async () => asDouble<File>({ lastModified: 0 }),
      createWritable: async () =>
        new WritableStream<Uint8Array>({ write: (chunk) => void written.push(chunk) })
    })
    const pick = vi.spyOn(saveTargets, 'chooseBrowserFigSaveHandle').mockResolvedValue(chosen)
    try {
      const toStorage = store.saveFigFileToStorage({ providerId: 'cloud', containerId: 'team' })
      await reached.promise
      const savingAs = store.saveFigFileAs()
      upload.reject(new Error('The upload failed'))
      await expect(toStorage).rejects.toThrow('The upload failed')
      expect(await savingAs).toBe(true)
    } finally {
      persist.mockRestore()
      pick.mockRestore()
    }
    expect(store.getDocumentFileHandle()).toBe(chosen)
    expect(store.getStorageBinding()).toBeNull()
    expect(written.length).toBeGreaterThan(0)
    expect(kept).toEqual([])
  })

  test('keeps a rename made while the upload waited, and goes back to the old target', async () => {
    store = createEditorStore(new SceneGraph())
    store.setDocumentSource('design.fig', 'fig')
    store.markDocumentChanged()
    const reached = createDeferred<undefined>()
    const upload = createDeferred<never>()
    const persist = vi.spyOn(storageSync, 'persistStorageCanvasLocally').mockImplementation(() => {
      reached.resolve(undefined)
      return upload.promise
    })
    try {
      const toStorage = store.saveFigFileToStorage({ providerId: 'cloud', containerId: 'team' })
      await reached.promise
      store.renameDocument('Checkout')
      upload.reject(new Error('The upload failed'))
      await expect(toStorage).rejects.toThrow('The upload failed')
    } finally {
      persist.mockRestore()
    }
    expect(store.state.documentName).toBe('Checkout')
    expect(store.getStorageBinding()).toBeNull()
  })
})

/**
 * A first save to a path, which names its library files from the new folder while it waits: an
 * edit is made and its recovery copy falls due before the save `ends`. Resolves once recovery has
 * written a copy, with no timer let run after the save ended.
 */
async function editWhileFirstSaveWaits(ends: 'saved' | 'failed') {
  const recovery = createMemoryRecoveryStore()
  resetRecoveryStoreForTests(recovery)
  const written = createDeferred<undefined>()
  const write = recovery.write.bind(recovery)
  recovery.write = async (input) => {
    const meta = await write(input)
    written.resolve(undefined)
    return meta
  }
  const release = createDeferred<undefined>()
  const writer = vi
    .spyOn(documentWrite, 'createDocumentWriter')
    .mockImplementation((options) => async (stream, version) => {
      await stream.cancel()
      await release.promise
      if (ends === 'failed') throw new Error('The disk is full')
      options.setSavedVersion(version)
      await options.onWriteSuccess?.(version)
      return true
    })
  const desktop = vi.spyOn(tauriEnv, 'isTauri').mockReturnValue(true)
  jest.useFakeTimers()
  try {
    store = createEditorStore(new SceneGraph())
    store.graph.enabledLibraries.set('kit', {
      libraryId: 'kit',
      revisionId: 'r1',
      enabled: true,
      location: { kind: 'file', path: '/work/design/system.fig' }
    })
    store.markDocumentChanged()
    const saving = store.saveFigFileToPath('/work/app/screens.fig').catch(() => false)
    await settle()
    // Edited while the write waits, and its copy falls due, which waits for the save.
    store.markDocumentChanged()
    jest.advanceTimersByTime(RECOVERY_COPY_TIMING.maxWaitMs)
    await settle()
    expect(await recovery.list()).toEqual([])

    release.resolve(undefined)
    expect(await saving).toBe(ends === 'saved')
    await written.promise
    expect((await recovery.list()).map((copy) => copy.id)).toEqual([store.getRecoveryId()])
  } finally {
    jest.useRealTimers()
    desktop.mockRestore()
    writer.mockRestore()
    resetRecoveryStoreForTests()
  }
}

describe('a first save to a path that fails', () => {
  test('names the library files as it did before', async () => {
    store = createEditorStore(new SceneGraph())
    const location = { kind: 'file', path: '/work/design/system.fig' } as const
    store.graph.enabledLibraries.set('kit', {
      libraryId: 'kit',
      revisionId: 'r1',
      enabled: true,
      location
    })
    store.markDocumentChanged()
    // What follows the document's libraries, as a room does, hears of each move.
    let announced = 0
    store.onEditorEvent('document:libraries-changed', () => announced++)
    const desktop = vi.spyOn(tauriEnv, 'isTauri').mockReturnValue(true)
    try {
      // The desktop's file system is not there, so the write fails.
      await store.saveFigFileToPath('/work/app/screens.fig').catch(() => false)
    } finally {
      desktop.mockRestore()
    }
    expect(store.getDocumentFilePath()).toBeNull()
    expect(store.graph.enabledLibraries.get('kit')?.location).toEqual(location)
    expect(announced).toBe(2)
  })

  test('keeps a recovery copy of the edits it held back while the save waited', async () => {
    await editWhileFirstSaveWaits('failed')
  })
})

describe('a first save to a path that succeeds', () => {
  test('keeps a recovery copy of an edit made while the save waited', async () => {
    await editWhileFirstSaveWaits('saved')
  })

  test('saves an edit made while the save ran once file autosave turns on', async () => {
    const wasOn = autosaveFilesEnabled.value
    setAutosaveFilesEnabled(true)
    const versions: number[] = []
    const secondWrite = createDeferred<undefined>()
    const writer = vi
      .spyOn(documentWrite, 'createDocumentWriter')
      .mockImplementation((options) => async (stream, version) => {
        await stream.cancel()
        versions.push(version)
        // The person edits on while the first write runs.
        if (versions.length === 1) store.markDocumentChanged()
        else secondWrite.resolve(undefined)
        options.setSavedVersion(version)
        await options.onWriteSuccess?.(version)
        return true
      })
    const desktop = vi.spyOn(tauriEnv, 'isTauri').mockReturnValue(true)
    // The file keeps the time the document last wrote it, so autosave may write over it.
    const modified = vi.spyOn(sourceModified, 'readFileModified').mockResolvedValue(1)
    try {
      store = createEditorStore(new SceneGraph())
      store.markDocumentChanged()
      expect(await store.saveFigFileToPath('/work/app/screens.fig')).toBe(true)

      await secondWrite.promise
      expect(versions).toHaveLength(2)
      expect(store.state.autosaveEnabled).toBe(true)
    } finally {
      desktop.mockRestore()
      modified.mockRestore()
      writer.mockRestore()
      setAutosaveFilesEnabled(wasOn)
    }
  })
})
