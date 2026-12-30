import { afterEach, describe, expect, jest, test, vi } from 'bun:test'

import { exportFigFile, parseFigFile } from '@open-pencil/core/io/formats/fig'
import * as fig from '@open-pencil/core/io/formats/fig'
import { initCodec } from '@open-pencil/kiwi/fig/codec'
import { SceneGraph } from '@open-pencil/scene-graph'
import { createDeferred } from '@open-pencil/std/async'
import { asDouble } from '@open-pencil/test-support/doubles'
import { libraryResourcesPastedTwice } from '@open-pencil/test-support/library'

import { autosaveFilesEnabled, setAutosaveFilesEnabled } from '@/app/document/autosave/preferences'
import * as browserIO from '@/app/document/io/browser'
import * as saveTargets from '@/app/document/io/save/targets'
import * as sourceModified from '@/app/document/io/source/modified'
import * as documentWrite from '@/app/document/io/write'
import { createMemoryRecoveryStore } from '@/app/document/recovery/memory'
import { RECOVERY_COPY_TIMING } from '@/app/document/recovery/schedule'
import { getRecoveryStore, resetRecoveryStoreForTests } from '@/app/document/recovery/store'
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

test('a failed Save As leaves the edited document saving to its original file', async () => {
  const originalWrite = vi.fn()
  const original = asDouble<FileSystemFileHandle>({
    kind: 'file',
    name: 'original.fig',
    getFile: async () => asDouble<File>({ lastModified: 0 }),
    createWritable: async () => new WritableStream<Uint8Array>({ close: originalWrite })
  })
  const refused = asDouble<FileSystemFileHandle>({
    kind: 'file',
    name: 'copy.fig',
    createWritable: async () =>
      new WritableStream<Uint8Array>({
        close() {
          throw new Error('Disk full')
        }
      })
  })
  store = createEditorStore(new SceneGraph())
  store.setDocumentSource('original.fig', 'fig', original)
  store.renameDocument('original')
  store.markDocumentChanged()
  const pick = vi.spyOn(saveTargets, 'chooseBrowserFigSaveHandle').mockResolvedValue(refused)
  try {
    await expect(store.saveFigFileAs()).rejects.toThrow('Disk full')
    expect(store.state.documentName).toBe('original')
    expect(store.getDocumentFileHandle()).toBe(original)
    expect(store.hasUnsavedChanges()).toBe(true)

    expect(await store.saveFigFile()).toBe(true)
    expect(originalWrite).toHaveBeenCalledTimes(1)
  } finally {
    pick.mockRestore()
  }
})

test('overlapping failed Save As requests restore the original document', async () => {
  const original = asDouble<FileSystemFileHandle>({
    name: 'Draft.fig',
    getFile: async () => asDouble<File>({ lastModified: 0 })
  })
  store = createEditorStore(new SceneGraph())
  store.setDocumentSource('Draft.fig', 'fig', original)
  store.renameDocument('Draft')
  store.markDocumentChanged()

  const firstStarted = createDeferred<undefined>()
  const firstWrite = createDeferred<undefined>()
  const secondPicked = createDeferred<undefined>()
  const first = asDouble<FileSystemFileHandle>({
    name: 'first.fig',
    createWritable: async () =>
      new WritableStream<Uint8Array>({
        close() {
          firstStarted.resolve(undefined)
          return firstWrite.promise
        }
      })
  })
  const second = asDouble<FileSystemFileHandle>({
    name: 'second.fig',
    createWritable: async () => {
      throw new Error('Second destination is full')
    }
  })
  const pick = vi
    .spyOn(saveTargets, 'chooseBrowserFigSaveHandle')
    .mockResolvedValueOnce(first)
    .mockImplementationOnce(async () => {
      secondPicked.resolve(undefined)
      return second
    })
  try {
    const firstResult = store.saveFigFileAs().catch((error: unknown) => error)
    await firstStarted.promise
    const secondResult = store.saveFigFileAs().catch((error: unknown) => error)
    await secondPicked.promise
    firstWrite.reject(new Error('First destination is full'))
    expect(await firstResult).toMatchObject({ message: 'First destination is full' })
    expect(await secondResult).toMatchObject({ message: 'Second destination is full' })

    expect(store.state.documentName).toBe('Draft')
    expect(store.getDocumentFileHandle()).toBe(original)
    expect(store.hasUnsavedChanges()).toBe(true)
  } finally {
    firstWrite.resolve(undefined)
    pick.mockRestore()
  }
})

test.each(['Save', 'Autosave'] as const)(
  '%s requested during failed Save As writes to the restored file',
  async (mode) => {
    const blocked = createDeferred<undefined>()
    const writing = createDeferred<undefined>()
    const written = createDeferred<'original' | 'copy'>()
    const original = asDouble<FileSystemFileHandle>({
      name: 'Original.fig',
      getFile: async () => new File([], 'Original.fig'),
      createWritable: async () =>
        new WritableStream<Uint8Array>({ close: () => written.resolve('original') })
    })
    let attempts = 0
    const copy = asDouble<FileSystemFileHandle>({
      name: 'Copy.fig',
      getFile: async () => new File([], 'Copy.fig'),
      createWritable: async () => {
        if (attempts++ > 0) {
          return new WritableStream<Uint8Array>({ close: () => written.resolve('copy') })
        }
        writing.resolve(undefined)
        await blocked.promise
        throw new Error('Disk full')
      }
    })
    store = createEditorStore(new SceneGraph())
    store.setDocumentSource('Original.fig', 'fig', original)
    const stream = vi.spyOn(fig, 'exportFigFileStream').mockImplementation(
      async () =>
        new ReadableStream({
          start(controller) {
            controller.close()
          }
        })
    )
    const pick = vi.spyOn(saveTargets, 'chooseBrowserFigSaveHandle').mockResolvedValue(copy)
    try {
      store.state.autosaveEnabled = mode === 'Autosave'
      store.state.roomKeepsEdits = mode === 'Autosave'
      store.markDocumentChanged()
      const savingAs = store.saveFigFileAs().catch((error: unknown) => error)
      await writing.promise
      store.markDocumentChanged()
      // Leaving a live room makes autosave request its pending write immediately.
      store.state.roomKeepsEdits = false
      const saving = mode === 'Save' ? store.saveFigFile() : null
      await Bun.sleep(0)
      blocked.resolve(undefined)
      expect(await savingAs).toMatchObject({ message: 'Disk full' })
      expect(await written.promise).toBe('original')
      expect(attempts).toBe(1)
      if (saving) {
        expect(await saving).toBe(true)
        expect(store.getSourceIdentity().handle).toBe(original)
        expect(store.hasUnsavedChanges()).toBe(false)
      }
    } finally {
      blocked.resolve(undefined)
      stream.mockRestore()
      pick.mockRestore()
    }
  }
)

function refusedBrowserFile() {
  return asDouble<FileSystemFileHandle>({
    kind: 'file',
    name: 'Copy.fig',
    getFile: async () => new File([], 'Copy.fig'),
    createWritable: vi.fn(async () => {
      throw new DOMException('The browser refused the file', 'NotAllowedError')
    })
  })
}

test('closing a document stops destination writes queued behind Save As', async () => {
  const started = createDeferred<undefined>()
  const blocked = createDeferred<undefined>()
  const originalWrite = vi.fn(async () => new WritableStream<Uint8Array>())
  const original = asDouble<FileSystemFileHandle>({
    name: 'Original.fig',
    getFile: async () => new File([], 'Original.fig'),
    createWritable: originalWrite
  })
  const copy = asDouble<FileSystemFileHandle>({
    name: 'Copy.fig',
    getFile: async () => new File([], 'Copy.fig'),
    createWritable: async () => {
      started.resolve(undefined)
      await blocked.promise
      throw new Error('Disk full')
    }
  })
  const secondPick = asDouble<FileSystemFileHandle>({
    name: 'Second.fig',
    getFile: async () => new File([], 'Second.fig'),
    createWritable: async () => new WritableStream<Uint8Array>()
  })
  store = createEditorStore(new SceneGraph())
  store.setDocumentSource('Original.fig', 'fig', original)
  const picker = vi
    .spyOn(saveTargets, 'chooseBrowserFigSaveHandle')
    .mockResolvedValueOnce(copy)
    .mockResolvedValueOnce(secondPick)
  const build = vi
    .spyOn(fig, 'exportFigFileStream')
    .mockImplementation(
      async () => new ReadableStream({ start: (controller) => controller.close() })
    )
  const upload = vi
    .spyOn(storageSync, 'persistStorageCanvasLocally')
    .mockResolvedValue({ revision: 1, base: { localRevision: 1, remoteRevision: null } })

  try {
    const first = store.saveFigFileAs().catch((error: unknown) => error)
    await started.promise
    const waiting = Promise.all([
      store.saveFigFile(),
      store.saveFigFileAs(),
      store.saveFigFileToStorage(CLOUD)
    ])
    await Bun.sleep(0)
    store.dispose()
    blocked.resolve(undefined)
    expect(await first).toMatchObject({ message: 'Disk full' })
    expect(await waiting).toEqual([false, false, false])
    expect(build).toHaveBeenCalledTimes(1)
    expect(originalWrite).not.toHaveBeenCalled()
    expect(upload).not.toHaveBeenCalled()
  } finally {
    blocked.resolve(undefined)
    build.mockRestore()
    picker.mockRestore()
    upload.mockRestore()
  }
})

test('keeps a successful first download when recovery cleanup fails', async () => {
  store = createEditorStore(new SceneGraph())
  store.markDocumentChanged()
  const refused = refusedBrowserFile()
  const picker = vi.spyOn(saveTargets, 'chooseBrowserFigSaveHandle').mockResolvedValue(refused)
  const download = vi.spyOn(browserIO, 'downloadBlob').mockReturnValue(undefined)
  const cleanup = vi
    .spyOn(getRecoveryStore(), 'remove')
    .mockRejectedValueOnce(new Error('Recovery store is unavailable'))
  const warn = vi.spyOn(console, 'warn').mockReturnValue(undefined)

  try {
    expect(await store.saveFigFileAs()).toBe(true)
    expect(store.getDocumentFileHandle()).toBeNull()
    expect(store.hasUnsavedChanges()).toBe(false)
    expect(store.state.documentName).toBe('Copy')
    expect(cleanup).toHaveBeenCalled()
    store.markDocumentChanged()
    expect(await store.saveFigFile()).toBe(true)
    expect(picker).toHaveBeenCalledTimes(1)
    expect(download.mock.calls.map(([, filename]) => filename)).toEqual(['Copy.fig', 'Copy.fig'])
  } finally {
    warn.mockRestore()
    cleanup.mockRestore()
    download.mockRestore()
    picker.mockRestore()
  }
})

test('a failed first download does not keep the file the browser refused', async () => {
  store = createEditorStore(new SceneGraph())
  store.markDocumentChanged()
  const refused = refusedBrowserFile()
  const picker = vi.spyOn(saveTargets, 'chooseBrowserFigSaveHandle').mockResolvedValue(refused)
  const download = vi.spyOn(browserIO, 'downloadBlob').mockImplementationOnce(() => {
    throw new Error('Download failed')
  })

  try {
    await expect(store.saveFigFileAs()).rejects.toThrow('Download failed')
    expect(store.getDocumentFileHandle()).toBeNull()
    expect(store.state.documentName).toBe('Untitled')
    expect(store.hasUnsavedChanges()).toBe(true)
  } finally {
    download.mockRestore()
    picker.mockRestore()
  }
})

test('preserves a storage rename back to the picked name when Save As fails', async () => {
  storedDocument()
  store.state.autosaveEnabled = false
  const failed = createDeferred<undefined>()
  const writing = createDeferred<undefined>()
  const copy = asDouble<FileSystemFileHandle>({
    name: 'Copy.fig',
    createWritable: async () => {
      writing.resolve(undefined)
      await failed.promise
      throw new Error('Disk full')
    }
  })
  const pick = vi.spyOn(saveTargets, 'chooseBrowserFigSaveHandle').mockResolvedValue(copy)
  try {
    const saving = store.saveFigFileAs().catch((error: unknown) => error)
    await writing.promise
    store.renameDocument('Review')
    store.renameDocument('Copy')
    failed.resolve(undefined)
    expect(await saving).toMatchObject({ message: 'Disk full' })
    expect(store.getStorageBinding()).toMatchObject(CLOUD)
    expect(store.state.documentName).toBe('Copy')
    expect(store.hasUnsavedChanges()).toBe(true)
  } finally {
    failed.resolve(undefined)
    pick.mockRestore()
  }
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
