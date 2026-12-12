import { afterEach, describe, expect, jest, test } from 'bun:test'

import { until } from '@vueuse/core'
import { nextTick } from 'vue'

import { SceneGraph } from '@open-pencil/scene-graph'
import { createDeferred, type Deferred } from '@open-pencil/std/async'
import { asDouble } from '@open-pencil/test-support/doubles'

import { FileChangedOnDiskError } from '@/app/document/io/source/modified'
import { createEditorStore, type EditorStore } from '@/app/editor/session'
import { appPreferences, DEFAULT_APP_PREFERENCES } from '@/app/settings/preferences/store'
import { toast } from '@/app/shell/ui'

/** Autosave's wait after the last edit. */
const EDIT_SAVE_DELAY_MS = 3_000
const CLOUD = { providerId: 'cloud', containerId: 'workspace', documentId: 'document' }

const stores: EditorStore[] = []

interface FileDouble {
  /** The file's time, which a test changes as another app would. */
  modified: number
  /** Whether the file's time can be read, as a handle whose permission was revoked cannot. */
  readable: boolean
  writes: number
  /** Resolves once a write starts; the first write waits for `releaseFirstWrite`. */
  writing: Deferred<void>
  releaseFirstWrite: Deferred<void> | null
}

function fileDouble(): FileDouble {
  return {
    modified: 1,
    readable: true,
    writes: 0,
    writing: createDeferred(),
    releaseFirstWrite: null
  }
}

function fileHandle(file: FileDouble): FileSystemFileHandle {
  return asDouble<FileSystemFileHandle>({
    kind: 'file',
    name: 'Checkout.fig',
    getFile: async () => {
      if (!file.readable) throw new DOMException('Permission revoked', 'NotAllowedError')
      return new File([new Uint8Array()], 'Checkout.fig', { lastModified: file.modified })
    },
    createWritable: async () => {
      const first = file.writes === 0
      file.writing.resolve()
      return new WritableStream({
        async close() {
          if (first) await file.releaseFirstWrite?.promise
          file.modified++
          file.writes++
        }
      })
    }
  })
}

async function openFileDocument(file = fileDouble()) {
  const store = createEditorStore(new SceneGraph())
  stores.push(store)
  store.setDocumentSource('Checkout.fig', 'fig', fileHandle(file))
  // Lets the file's time be read.
  for (let step = 0; step < 20; step++) await Promise.resolve()
  return store
}

/** Edits the document and lets autosave's wait after the edit pass. */
async function editAndWait(store: EditorStore) {
  jest.useFakeTimers()
  try {
    store.markDocumentChanged()
    await nextTick()
    jest.advanceTimersByTime(EDIT_SAVE_DELAY_MS)
  } finally {
    jest.useRealTimers()
  }
}

function nextAutosaveFailure(store: EditorStore) {
  const failed = createDeferred<unknown>()
  const listener = store.onAutosaveFailed((error) => failed.resolve(error))
  return failed.promise.finally(() => listener.off())
}

afterEach(() => {
  for (const store of stores.splice(0)) store.dispose()
  appPreferences.value = structuredClone(DEFAULT_APP_PREFERENCES)
  // A refused autosave's failure notice would be the next test's.
  for (const entry of toast.toasts.value) toast.remove(entry.id)
})

// #2825: a document opened from a .fig file never wrote its edits back, whatever the settings.
describe('autosave of a document opened from a file', () => {
  test('is off until File › Autosave turns it on', async () => {
    expect((await openFileDocument()).state.autosaveEnabled).toBe(false)
  })

  test('follows the last choice for a file document, in open tabs and those opened later', async () => {
    const first = await openFileDocument()
    const other = await openFileDocument()
    first.setAutosave(true)
    await nextTick()
    expect(other.state.autosaveEnabled).toBe(true)
    expect((await openFileDocument()).state.autosaveEnabled).toBe(true)
    other.setAutosave(false)
    await nextTick()
    expect(first.state.autosaveEnabled).toBe(false)
  })

  test('leaves the choice for files alone when a stored document changes its own', async () => {
    const file = await openFileDocument()
    const stored = createEditorStore(new SceneGraph())
    stores.push(stored)
    stored.setStorageDocumentSource(CLOUD, 'Untitled')
    stored.setAutosave(false)
    stored.setAutosave(true)
    await nextTick()
    expect(file.state.autosaveEnabled).toBe(false)
    expect(stored.state.autosaveEnabled).toBe(true)
  })

  test('saves edits made while it was off as soon as it turns on', async () => {
    const file = fileDouble()
    const opened = await openFileDocument(file)
    // The wait after the edit runs on a clock that never moves, so only turning autosave on saves.
    jest.useFakeTimers()
    try {
      opened.markDocumentChanged()
      await nextTick()
    } finally {
      jest.useRealTimers()
    }
    opened.setAutosave(true)
    await until(() => opened.hasUnsavedChanges()).toBe(false)
    expect(file.writes).toBe(1)
  })

  test('saves an edit made during its own write straight after it', async () => {
    const file = fileDouble()
    file.releaseFirstWrite = createDeferred()
    const opened = await openFileDocument(file)
    opened.setAutosave(true)
    const errors: unknown[] = []
    opened.onAutosaveFailed((error) => errors.push(error))
    await editAndWait(opened)
    await file.writing.promise
    // Waits for the write in progress, then starts as soon as it ends, as an agent's edits do.
    await editAndWait(opened)
    file.releaseFirstWrite.resolve()
    await until(() => opened.hasUnsavedChanges()).toBe(false)
    expect(errors).toEqual([])
    expect(file.writes).toBe(2)
  })

  test('pauses instead of writing over a file another app changed since the document read it', async () => {
    const file = fileDouble()
    const opened = await openFileDocument(file)
    opened.setAutosave(true)
    const failed = nextAutosaveFailure(opened)
    file.modified = 2
    await editAndWait(opened)
    expect(await failed).toBeInstanceOf(FileChangedOnDiskError)
    expect(file.writes).toBe(0)
    expect(opened.hasUnsavedChanges()).toBe(true)
    expect(opened.state.autosaveEnabled).toBe(false)
  })

  test('pauses when it cannot read the file time to compare', async () => {
    const file = fileDouble()
    const opened = await openFileDocument(file)
    opened.setAutosave(true)
    const failed = nextAutosaveFailure(opened)
    file.readable = false
    await editAndWait(opened)
    expect(await failed).toBeInstanceOf(FileChangedOnDiskError)
    expect(file.writes).toBe(0)
    expect(opened.state.autosaveEnabled).toBe(false)
  })
})
