import { afterEach, describe, expect, test, vi } from 'bun:test'

import { createEditor, type Editor } from '@open-pencil/core'
import { asDouble } from '@open-pencil/test-support/doubles'

import {
  createDocumentSourceActions,
  createDocumentSourceState
} from '@/app/document/io/source/actions'
import * as recovery from '@/app/document/recovery'
import * as thumbnails from '@/app/recent-files/thumbnails'

const cleanups: Array<() => void> = []

afterEach(() => {
  for (const cleanup of cleanups.splice(0)) {
    cleanup()
  }
  vi.restoreAllMocks()
})

function installDesktopWindow() {
  const original = Object.getOwnPropertyDescriptor(globalThis, 'window')
  Object.defineProperty(globalThis, 'window', {
    value: { __TAURI_INTERNALS__: {} },
    configurable: true,
    writable: true
  })
  cleanups.push(() => {
    if (original) {
      Object.defineProperty(globalThis, 'window', original)
    } else {
      Reflect.deleteProperty(globalThis, 'window')
    }
  })
}

function recordProtectedVersions() {
  const protectedVersions: number[] = []
  const createRecovery = recovery.createDocumentRecovery
  vi.spyOn(recovery, 'createDocumentRecovery').mockImplementation((options) => {
    const controller = createRecovery(options)
    const markProtectedVersion = controller.markProtectedVersion.bind(controller)
    controller.markProtectedVersion = async (version) => {
      protectedVersions.push(version)
      await markProtectedVersion(version)
    }
    return controller
  })
  return protectedVersions
}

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
    withdrawReloadOffer: () => undefined,
    getRenderer: () => asDouble<NonNullable<Editor['renderer']>>({}),
    ...source
  })
  installDesktopWindow()
  cleanups.push(() => {
    actions.disposeDocumentIO()
    editor.dispose()
  })
  return actions
}

describe('the cover drawn after a desktop save', () => {
  test('still protects the saved version when the cover cannot be drawn', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined)
    const lostContext = new Error('The GPU context was lost')
    const draw = vi.spyOn(thumbnails, 'drawHomeCardCover').mockImplementation(() => {
      throw lostContext
    })
    const protectedVersions = recordProtectedVersions()
    const actions = savedDesktopDocument()
    actions.markDocumentChanged()

    expect(await actions.saveFigFile()).toBe(true)
    await Promise.resolve()

    expect(draw).toHaveBeenCalledTimes(1)
    expect(protectedVersions).toHaveLength(1)
    expect(warn.mock.calls.map(([, error]) => error)).toContain(lostContext)
  })
})
