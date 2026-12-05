import { afterEach, describe, expect, test, vi } from 'bun:test'

import { exportFigFile, parseFigFile } from '@open-pencil/core/io/formats/fig'
import { initCodec } from '@open-pencil/kiwi/fig/codec'
import { SceneGraph } from '@open-pencil/scene-graph'
import { createDeferred } from '@open-pencil/std/async'
import { asDouble } from '@open-pencil/test-support/doubles'
import { libraryResourcesPastedTwice } from '@open-pencil/test-support/library'

import * as saveTargets from '@/app/document/io/save/targets'
import { createEditorStore, type EditorStore } from '@/app/editor/session'
import * as storageSync from '@/app/storage/sync/persist'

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
