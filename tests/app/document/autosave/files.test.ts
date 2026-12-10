import { afterEach, describe, expect, test } from 'bun:test'

import { SceneGraph } from '@open-pencil/scene-graph'
import { createDeferred } from '@open-pencil/std/async'
import { asDouble } from '@open-pencil/test-support/doubles'

import { createEditorStore, type EditorStore } from '@/app/editor/session'
import { appPreferences, DEFAULT_APP_PREFERENCES } from '@/app/settings/preferences/store'
import { toast } from '@/app/shell/ui'

/** Longer than autosave's delay after the last edit, so its save has run. */
const AFTER_AUTOSAVE_MS = 4_500

let store: EditorStore

/** A granted file whose time the test sets, counting the writes it is opened for. */
function fileHandle(modified: () => number, writes: { opened: number }): FileSystemFileHandle {
  return asDouble<FileSystemFileHandle>({
    kind: 'file',
    name: 'Checkout.fig',
    getFile: async () => new File([new Uint8Array()], 'Checkout.fig', { lastModified: modified() }),
    createWritable: async () => {
      writes.opened++
      throw new Error('This test does not write files')
    }
  })
}

async function openFileDocument(file: FileSystemFileHandle) {
  store = createEditorStore(new SceneGraph())
  store.setDocumentSource('Checkout.fig', 'fig', file)
  // Lets the file's time be read, without any timer.
  for (let step = 0; step < 20; step++) await Promise.resolve()
  return store
}

afterEach(() => {
  store.dispose()
  appPreferences.value = structuredClone(DEFAULT_APP_PREFERENCES)
  // The refused autosave's failure notice would be the next test's.
  for (const entry of toast.toasts.value) toast.remove(entry.id)
})

// #2825: a document opened from a .fig file never wrote its edits back, whatever the settings.
describe('autosave of a document opened from a file', () => {
  test('is on for a file document by default', async () => {
    const opened = await openFileDocument(fileHandle(() => 1, { opened: 0 }))
    expect(opened.state.autosaveEnabled).toBe(true)
  })

  test('stays off when files are not to be saved automatically', async () => {
    const preferences = structuredClone(DEFAULT_APP_PREFERENCES)
    preferences.recovery.autosaveFiles = false
    appPreferences.value = preferences
    const opened = await openFileDocument(fileHandle(() => 1, { opened: 0 }))
    expect(opened.state.autosaveEnabled).toBe(false)
  })

  test(
    'never writes over a file another app changed since the document read it',
    async () => {
      let modified = 1
      const writes = { opened: 0 }
      const opened = await openFileDocument(fileHandle(() => modified, writes))
      const failed = createDeferred<unknown>()
      opened.onAutosaveFailed((error) => failed.resolve(error))
      modified = 2
      opened.markDocumentChanged()
      const error = await Promise.race([
        failed.promise,
        Bun.sleep(AFTER_AUTOSAVE_MS).then(() => null)
      ])
      expect(String(error)).toContain('changed on disk')
      expect(writes.opened).toBe(0)
      expect(opened.hasUnsavedChanges()).toBe(true)
    },
    AFTER_AUTOSAVE_MS + 2_000
  )
})
