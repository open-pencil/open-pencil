import { expect, spyOn, test } from 'bun:test'

import * as figModule from '@open-pencil/core/io/formats/fig'
import { SceneGraph } from '@open-pencil/scene-graph'
import { asDouble } from '@open-pencil/test-support/doubles'

import { FileChangedOnDiskError } from '@/app/document/io/source/modified'
import { createHomeTab, openFileInNewTab } from '@/app/tabs'

import { settle, useAutomationHandlerGlobals } from '#tests/helpers/automation/handlers'

useAutomationHandlerGlobals()

test('a file opened from a handle keeps the time of the bytes it read', async () => {
  spyOn(figModule, 'readFigFile').mockImplementation(async () => new SceneGraph())
  const outcome = Promise.withResolvers<unknown>()
  // Another app wrote the file after the person dropped it, before the open could read its time.
  const handle = asDouble<FileSystemFileHandle>({
    kind: 'file',
    name: 'dropped.fig',
    getFile: async () => new File([], 'dropped.fig', { lastModified: 2 }),
    createWritable: async () => {
      outcome.resolve('wrote over the newer file')
      return new WritableStream()
    }
  })
  createHomeTab()
  const store = await settle(
    openFileInNewTab(new File([], 'dropped.fig', { lastModified: 1 }), { handle })
  )

  const listener = store.onAutosaveFailed((error) => outcome.resolve(error))
  try {
    store.setAutosave(true)
    store.markDocumentChanged()
    expect(await outcome.promise).toBeInstanceOf(FileChangedOnDiskError)
  } finally {
    listener.off()
  }
})
