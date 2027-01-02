import { afterEach, expect, test, vi } from 'bun:test'

import * as fig from '@open-pencil/core/io/formats/fig'
import { SceneGraph } from '@open-pencil/scene-graph'
import { createDeferred } from '@open-pencil/std/async'
import { asDouble } from '@open-pencil/test-support/doubles'

import * as browserIO from '@/app/document/io/browser'
import * as saveTargets from '@/app/document/io/save/targets'
import { getRecoveryStore } from '@/app/document/recovery/store'
import { createEditorStore, type EditorStore } from '@/app/editor/session'
import * as storageSync from '@/app/storage/sync/persist'

const CLOUD = { providerId: 'cloud', containerId: 'workspace', documentId: 'document' }

let store: EditorStore

afterEach(() => store.dispose())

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
      getFile: async () => new File([], 'Original.fig', { lastModified: 1 }),
      createWritable: async () =>
        new WritableStream<Uint8Array>({ close: () => written.resolve('original') })
    })
    let attempts = 0
    const copy = asDouble<FileSystemFileHandle>({
      name: 'Copy.fig',
      getFile: async () => new File([], 'Copy.fig', { lastModified: 1 }),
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
    getFile: async () => new File([], 'Copy.fig', { lastModified: 1 }),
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
    getFile: async () => new File([], 'Original.fig', { lastModified: 1 }),
    createWritable: originalWrite
  })
  const copy = asDouble<FileSystemFileHandle>({
    name: 'Copy.fig',
    getFile: async () => new File([], 'Copy.fig', { lastModified: 1 }),
    createWritable: async () => {
      started.resolve(undefined)
      await blocked.promise
      throw new Error('Disk full')
    }
  })
  const secondPick = asDouble<FileSystemFileHandle>({
    name: 'Second.fig',
    getFile: async () => new File([], 'Second.fig', { lastModified: 1 }),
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
  store = createEditorStore(new SceneGraph())
  store.setStorageDocumentSource(CLOUD, 'Untitled')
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
