import { afterEach, describe, expect, test, vi } from 'bun:test'

import { until } from '@vueuse/core'
import { noop } from 'es-toolkit'

import { SceneGraph } from '@open-pencil/scene-graph'
import { createDeferred } from '@open-pencil/std/async'
import { asDouble } from '@open-pencil/test-support/doubles'

import {
  answerConflictPrompt,
  conflictPrompt,
  type ConflictChoice
} from '@/app/document/io/save/conflict/prompt'
import { saveAskingToReplace } from '@/app/document/io/save/conflict/save'
import { isSamePath } from '@/app/document/io/source/guard'
import * as sourceModified from '@/app/document/io/source/modified'
import { FileChangedOnDiskError, type ChangedFile } from '@/app/document/io/source/modified'
import { createEditorStore, type EditorStore } from '@/app/editor/session'
import { appPreferences, DEFAULT_APP_PREFERENCES } from '@/app/settings/preferences/store'
import { toast } from '@/app/shell/ui'
import * as tauriEnv from '@/app/tauri/env'

import { settle } from '#tests/helpers/async'
import { clearToasts } from '#tests/helpers/toasts'

const stores: EditorStore[] = []

/** A file on disk that another program can change; `onWritten` runs before a save swaps in. */
function fileOnDisk() {
  const file = {
    modified: 1,
    content: 'opened',
    onWritten: noop as () => void,
    change() {
      file.modified += 10
      file.content = 'theirs'
    }
  }
  const handle = asDouble<FileSystemFileHandle>({
    kind: 'file',
    name: 'Checkout.fig',
    getFile: async () => new File([file.content], 'Checkout.fig', { lastModified: file.modified }),
    createWritable: async () =>
      new WritableStream({
        write: () => file.onWritten(),
        close() {
          file.modified++
          file.content = 'ours'
        }
      })
  })
  return { file, handle }
}

async function openEdited() {
  const { file, handle } = fileOnDisk()
  const store = createEditorStore(new SceneGraph())
  stores.push(store)
  store.setDocumentSource('Checkout.fig', 'fig', handle)
  await settle()
  store.markDocumentChanged()
  /** The change as a save finds it now. */
  const changed = () => ({ file: { path: null, handle }, modified: file.modified })
  return { file, store, changed }
}

afterEach(() => {
  for (const store of stores.splice(0)) store.dispose()
  clearToasts()
  appPreferences.value = structuredClone(DEFAULT_APP_PREFERENCES)
})

describe('saving over a file another program changed', () => {
  test('is refused, keeping the file and the edits', async () => {
    const { file, store } = await openEdited()
    file.change()
    await expect(store.saveFigFile()).rejects.toBeInstanceOf(FileChangedOnDiskError)
    expect(file.content).toBe('theirs')
    expect(store.hasUnsavedChanges()).toBe(true)
  })

  test('is refused when the change comes while the save is written', async () => {
    const { file, store } = await openEdited()
    file.onWritten = () => {
      if (file.content !== 'theirs') file.change()
    }
    await expect(store.saveFigFile()).rejects.toBeInstanceOf(FileChangedOnDiskError)
    expect(file.content).toBe('theirs')
  })

  test('is refused for the file the save was asked for, wherever the document went since', async () => {
    const { file, store } = await openEdited()
    const elsewhere = fileOnDisk()
    file.onWritten = () => {
      if (file.content === 'theirs') return
      store.setDocumentSource('Copy.fig', 'fig', elsewhere.handle)
      file.change()
    }
    await expect(store.saveFigFile()).rejects.toBeInstanceOf(FileChangedOnDiskError)
    expect(file.content).toBe('theirs')
  })

  test('checks the file a save writes when the document moved before it was built', async () => {
    const { store } = await openEdited()
    const elsewhere = fileOnDisk()
    const saving = store.saveFigFile()
    store.setDocumentSource('Copy.fig', 'fig', elsewhere.handle, undefined, elsewhere.file.modified)
    elsewhere.file.change()
    await expect(saving).rejects.toBeInstanceOf(FileChangedOnDiskError)
    expect(elsewhere.file.content).toBe('theirs')
  })

  test('takes a path spelled another way for the same file', () => {
    expect(isSamePath('/work/./design.fig', '/work/design.fig')).toBe(true)
    expect(isSamePath('/work/design.fig', '/work/copy.fig')).toBe(false)
    expect(isSamePath('/work/design.fig', null)).toBe(false)
  })

  test('pauses autosave when the change comes while it writes', async () => {
    const { file, store } = await openEdited()
    file.onWritten = () => {
      if (file.content !== 'theirs') file.change()
    }
    const failed = createDeferred<unknown>()
    store.onAutosaveFailed((error) => failed.resolve(error))
    store.setAutosave(true)
    expect(await failed.promise).toBeInstanceOf(FileChangedOnDiskError)
    expect(store.state.autosaveEnabled).toBe(false)
    expect(file.content).toBe('theirs')
  })

  test('is refused at another spelling of the document’s own path', async () => {
    const desktop = vi.spyOn(tauriEnv, 'isTauri').mockReturnValue(true)
    const modified = vi.spyOn(sourceModified, 'readFileModified').mockResolvedValue(1)
    try {
      const store = createEditorStore(new SceneGraph())
      stores.push(store)
      store.setDocumentSource('design.fig', 'fig', undefined, '/work/design.fig')
      await settle()
      store.markDocumentChanged()
      modified.mockResolvedValue(2)
      await expect(store.saveFigFileToPath('/work/./design.fig')).rejects.toBeInstanceOf(
        FileChangedOnDiskError
      )
    } finally {
      modified.mockRestore()
      desktop.mockRestore()
    }
  })

  test('leaves saves one after another alone', async () => {
    const { file, store } = await openEdited()
    expect(await Promise.all([store.saveFigFile(), store.saveFigFile()])).toEqual([true, true])
    store.markDocumentChanged()
    expect(await store.saveFigFile()).toBe(true)
    expect(file.content).toBe('ours')
  })

  test.each<[ConflictChoice, boolean, string]>([
    ['replace', true, 'ours'],
    ['cancel', false, 'theirs']
  ])('asks the person, who may %s', async (choice, saved, content) => {
    const { file, store } = await openEdited()
    file.change()
    const saving = saveAskingToReplace(store)
    const prompt = await until(conflictPrompt).not.toBeNull()
    expect(prompt?.documentName).toBe(store.state.documentName)
    answerConflictPrompt(choice)
    expect(await saving).toBe(saved)
    expect(file.content).toBe(content)
    expect(store.hasUnsavedChanges()).toBe(!saved)
  })

  test('asks again when the file changes once more before the person answers', async () => {
    const { file, store } = await openEdited()
    file.change()
    const saving = saveAskingToReplace(store)
    const first = await until(conflictPrompt).not.toBeNull()
    file.change()
    answerConflictPrompt('replace')
    await until(conflictPrompt).toMatch((prompt) => prompt !== null && prompt !== first)
    expect(file.content).toBe('theirs')
    answerConflictPrompt('replace')
    expect(await saving).toBe(true)
    expect(file.content).toBe('ours')
  })

  test('asks in place of the notice that offers to reload', async () => {
    const { file, store } = await openEdited()
    file.change()
    store.reloadFromDisk()
    await settle()
    expect(toast.toasts.value).toHaveLength(1)
    const saving = saveAskingToReplace(store)
    await until(conflictPrompt).not.toBeNull()
    expect(toast.toasts.value).toHaveLength(0)
    // The file changing again meanwhile is what the question is already about.
    store.reloadFromDisk()
    await settle()
    expect(toast.toasts.value).toHaveLength(0)
    answerConflictPrompt('cancel')
    await saving
    // Cancel leaves the file as different as it was.
    expect(toast.toasts.value).toHaveLength(1)
  })

  test('replaces nothing when the document left the file it asked about', async () => {
    const { file, store } = await openEdited()
    const elsewhere = fileOnDisk()
    file.change()
    const saving = saveAskingToReplace(store)
    await until(conflictPrompt).not.toBeNull()
    store.setDocumentSource('Copy.fig', 'fig', elsewhere.handle)
    answerConflictPrompt('replace')
    expect(await saving).toBe(false)
    expect([file.content, elsewhere.file.content]).toEqual(['theirs', 'opened'])
  })

  test.each([
    ['a save', false],
    ['an allowed replacement', true]
  ])('asks nothing about a file the document left while %s was written', async (_, replacing) => {
    const { file, store } = await openEdited()
    const elsewhere = fileOnDisk()
    if (replacing) file.change()
    let moved = false
    file.onWritten = () => {
      if (moved) return
      moved = true
      store.setDocumentSource('Copy.fig', 'fig', elsewhere.handle)
      store.markDocumentChanged()
      file.change()
    }
    let questions = 0
    const saved = await saveAskingToReplace(store, async () =>
      ++questions === 1 && replacing ? 'replace' : 'cancel'
    )
    expect([saved, moved, questions]).toEqual([false, true, replacing ? 1 : 0])
    expect([file.content, elsewhere.file.content]).toEqual(['theirs', 'opened'])
    expect(store.hasUnsavedChanges()).toBe(true)
  })

  test('checks the file the document moved to while an allowed replacement was built', async () => {
    const { file, store, changed } = await openEdited()
    const elsewhere = fileOnDisk()
    file.change()
    const saving = store.saveFigFile({
      replacing: changed()
    })
    store.setDocumentSource('Copy.fig', 'fig', elsewhere.handle, undefined, elsewhere.file.modified)
    elsewhere.file.change()
    await expect(saving).rejects.toBeInstanceOf(FileChangedOnDiskError)
    expect(elsewhere.file.content).toBe('theirs')
  })

  test('brings the notice back only once every question is answered', async () => {
    const { file, store } = await openEdited()
    file.change()
    const first = saveAskingToReplace(store)
    const second = saveAskingToReplace(store)
    await until(conflictPrompt).not.toBeNull()
    await settle()
    answerConflictPrompt('cancel')
    await first
    await until(conflictPrompt).not.toBeNull()
    expect(toast.toasts.value).toHaveLength(0)
    answerConflictPrompt('cancel')
    await second
    expect(toast.toasts.value).toHaveLength(1)
  })

  test.each<[string, (store: EditorStore, changed: ChangedFile) => unknown]>([
    ['is saved over', (store, changed) => store.saveFigFile({ replacing: changed })],
    ['is left for another', (store) => store.setDocumentSource('Copy.fig', 'fig')],
    ['is closed', (store) => store.dispose()]
  ])('takes the notice back once the file %s', async (_, leave) => {
    const { file, store, changed } = await openEdited()
    file.change()
    store.reloadFromDisk()
    await settle()
    expect(toast.toasts.value).toHaveLength(1)
    await leave(store, changed())
    expect(toast.toasts.value).toHaveLength(0)
  })

  test('reloads the file in place of the edits when asked to', async () => {
    let reloads = 0
    const saved = await saveAskingToReplace(
      {
        state: { documentName: 'Checkout' },
        saveFigFile: () =>
          Promise.reject(
            new FileChangedOnDiskError({ file: { path: '/a.fig', handle: null }, modified: 2 })
          ),
        reloadDiscardingChanges: async () => void reloads++,
        askAboutChange: (_, ask) => ask()
      },
      async () => 'reload'
    )
    expect(saved).toBe(false)
    expect(reloads).toBe(1)
  })

  test('passes on any other failure without asking', async () => {
    const saving = saveAskingToReplace(
      {
        state: { documentName: 'Checkout' },
        saveFigFile: () => Promise.reject(new Error('Disk full')),
        reloadDiscardingChanges: () => Promise.resolve(),
        askAboutChange: (_, ask) => ask()
      },
      async () => {
        throw new Error('Unexpected question')
      }
    )
    await expect(saving).rejects.toThrow('Disk full')
  })
})
