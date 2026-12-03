import { afterEach, describe, expect, test, vi } from 'bun:test'

import { createEditor, type Editor } from '@open-pencil/core'
import { asDouble } from '@open-pencil/test-support/doubles'

import {
  createDocumentSourceActions,
  createDocumentSourceState
} from '@/app/document/io/source/actions'
import * as thumbnails from '@/app/recent-files/thumbnails'

const cleanups: Array<() => void> = []

afterEach(() => {
  for (const cleanup of cleanups.splice(0)) {
    cleanup()
  }
  vi.restoreAllMocks()
})

function savedDesktopDocument() {
  const editor = createEditor()
  editor.graph.createNode('RECTANGLE', editor.state.currentPageId, { width: 100, height: 100 })
  const source = createDocumentSourceState()
  source.setFilePath('/designs/cover.fig')
  source.setDocumentKeeper({ keep: async () => undefined })
  const state = Object.assign(editor.state, {
    documentName: 'Cover',
    autosaveEnabled: false,
    roomKeepsEdits: false
  })
  const actions = createDocumentSourceActions({
    editor,
    state,
    stopWatchingFile: () => undefined,
    startWatchingFile: async () => undefined,
    getRenderer: () => asDouble<NonNullable<Editor['renderer']>>({}),
    ...source
  })
  Reflect.set(globalThis, 'window', { __TAURI_INTERNALS__: {} })
  cleanups.push(() => {
    Reflect.deleteProperty(globalThis, 'window')
    actions.disposeDocumentIO()
    editor.dispose()
  })
  return actions
}

describe('the cover drawn after a desktop save', () => {
  test('reports a cover it could not draw as a preview failure, not a recovery one', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    vi.spyOn(thumbnails, 'drawHomeCardCover').mockImplementation(() => {
      throw new Error('The GPU context was lost')
    })
    const actions = savedDesktopDocument()
    actions.markDocumentChanged()

    expect(await actions.saveFigFile()).toBe(true)
    await Promise.resolve()

    const messages = warn.mock.calls.map(([message]) => message)
    expect(messages).toContain('[Recent files] Could not cache the preview after saving')
    expect(messages).not.toContain('[Recovery] Cleanup after document write failed:')
  })
})
