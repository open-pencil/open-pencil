import { afterEach, describe, expect, test, vi } from 'bun:test'

import type { Editor } from '@open-pencil/core'
import * as fig from '@open-pencil/core/io/formats/fig'
import { SceneGraph } from '@open-pencil/scene-graph'
import { createDeferred } from '@open-pencil/std/async'
import { asDouble } from '@open-pencil/test-support/doubles'

import * as importedDocument from '@/app/document/io/imported-document'
import { createReloadActions } from '@/app/document/io/read'
import * as reloadSource from '@/app/document/io/reload-source'
import * as reloadState from '@/app/document/io/reload-state'
import type { EditorPreparationController } from '@/app/editor/preparation/controller'
import { toast } from '@/app/shell/ui'

import { settle } from '#tests/helpers/async'
import { clearToasts } from '#tests/helpers/toasts'

function reloadHarness(
  unsaved: boolean | (() => boolean),
  source: { path: string | null } = { path: null },
  markDocumentSaved: () => void = vi.fn(),
  whenSavesSettled: () => Promise<void> = async () => undefined
) {
  const load = {
    id: 1,
    signal: new AbortController().signal,
    update: vi.fn(),
    complete: vi.fn(),
    fail: vi.fn(),
    cancel: vi.fn()
  }
  const begin = vi.fn(() => load)
  const getFilePath = vi.fn(() => source.path)
  let revision = 0
  let lastWriteTime = 0
  const releaseGraphResources = vi.fn()
  const actions = createReloadActions({
    editor: asDouble<Editor>({ graph: {}, requestRender: vi.fn(), releaseGraphResources }),
    state: asDouble({ documentName: 'Design', panX: 0, panY: 0, zoom: 1, currentPageId: '0:1' }),
    getFilePath,
    getFileHandle: () => null,
    hasUnsavedChanges: () => (typeof unsaved === 'function' ? unsaved() : unsaved),
    getDocumentRevision: () => revision,
    getLastWriteTime: () => lastWriteTime,
    whenSavesSettled,
    markDocumentSaved,
    preparationController: asDouble<EditorPreparationController>({ begin })
  })
  return {
    actions,
    begin,
    load,
    releaseGraphResources,
    edit: () => {
      revision++
    },
    wrote: () => {
      lastWriteTime++
    }
  }
}

afterEach(() => {
  vi.restoreAllMocks()
  clearToasts()
})

describe('reloading a document that changed on disk', () => {
  test('stops the open document’s reader worker before reading the file again', async () => {
    const stop = vi.spyOn(fig, 'stopFigReaderWorker').mockReturnValue(undefined)
    const read = vi.spyOn(reloadSource, 'readReloadSource').mockResolvedValue(null)
    const { actions, begin, load } = reloadHarness(false)

    await actions.reloadFromDisk()

    expect(load.complete).not.toHaveBeenCalled()
    expect(load.cancel).toHaveBeenCalledWith('retained-document')
    expect(stop).toHaveBeenCalledTimes(1)
    expect(stop.mock.invocationCallOrder[0]).toBeLessThan(read.mock.invocationCallOrder[0])
    expect(begin).toHaveBeenCalledTimes(1)
  })

  test('marks the file saved before the page it showed loads, so an edit meanwhile stays unsaved', async () => {
    vi.spyOn(fig, 'stopFigReaderWorker').mockReturnValue(undefined)
    vi.spyOn(reloadSource, 'readReloadSource').mockResolvedValue(new SceneGraph())
    vi.spyOn(importedDocument, 'applyImportedDocument').mockImplementation(
      async (_editor, _imported, _load, options) => options?.afterReplace?.()
    )
    const calls: string[] = []
    vi.spyOn(reloadState, 'restoreReloadState').mockImplementation(async () => {
      calls.push('restore')
    })
    const markDocumentSaved = vi.fn(() => calls.push('saved'))
    const { actions, load } = reloadHarness(
      false,
      { path: '/designs/design.fig' },
      markDocumentSaved
    )

    await actions.reloadFromDisk()

    expect(calls).toEqual(['saved', 'restore'])
    expect(load.fail).not.toHaveBeenCalled()
    expect(load.complete).toHaveBeenCalledTimes(1)
  })

  test('drops a reload when a save attaches the document to another file meanwhile', async () => {
    vi.spyOn(fig, 'stopFigReaderWorker').mockReturnValue(undefined)
    const source = { path: '/designs/design.fig' }
    const imported = new SceneGraph()
    vi.spyOn(reloadSource, 'readReloadSource').mockImplementation(async () => {
      source.path = '/designs/copy.fig'
      return imported
    })
    const apply = vi.spyOn(importedDocument, 'applyImportedDocument').mockResolvedValue(undefined)
    const markDocumentSaved = vi.fn()
    const { actions, load, releaseGraphResources } = reloadHarness(false, source, markDocumentSaved)

    await actions.reloadFromDisk()

    expect(releaseGraphResources).toHaveBeenCalledWith(imported)
    expect(apply).not.toHaveBeenCalled()
    expect(markDocumentSaved).not.toHaveBeenCalled()
    expect(load.fail).not.toHaveBeenCalled()
    expect(load.complete).not.toHaveBeenCalled()
    expect(load.cancel).toHaveBeenCalledWith('retained-document')
  })

  test('drops a reload when the document moves to another file while its page is prepared', async () => {
    vi.spyOn(fig, 'stopFigReaderWorker').mockReturnValue(undefined)
    const source = { path: '/designs/design.fig' }
    vi.spyOn(reloadSource, 'readReloadSource').mockResolvedValue(new SceneGraph())
    const replaced = vi.fn()
    vi.spyOn(importedDocument, 'applyImportedDocument').mockImplementation(
      async (_editor, _imported, _load, options) => {
        source.path = '/designs/copy.fig'
        options?.beforeReplace?.()
        replaced()
        options?.afterReplace?.()
      }
    )
    const { actions, load } = reloadHarness(false, source)

    await actions.reloadFromDisk()

    expect(replaced).not.toHaveBeenCalled()
    expect(load.fail).not.toHaveBeenCalled()
    expect(load.complete).not.toHaveBeenCalled()
    expect(load.cancel).toHaveBeenCalledWith('retained-document')
  })

  test('reads the file only once a save on its way is written', async () => {
    vi.spyOn(fig, 'stopFigReaderWorker').mockReturnValue(undefined)
    const saves = createDeferred<undefined>()
    const { actions, begin } = reloadHarness(false, undefined, undefined, () => saves.promise)

    const reloading = actions.reload()
    await settle()
    expect(begin).not.toHaveBeenCalled()
    saves.resolve(undefined)
    await reloading
    expect(begin).toHaveBeenCalledTimes(1)
  })

  test.each(['reload', 'reloadFromDisk'] as const)(
    'drops a %s when the document moves to another file while a save finishes',
    async (kind) => {
      const saves = createDeferred<undefined>()
      const source = { path: '/designs/design.fig' }
      const { actions, begin } = reloadHarness(false, source, undefined, () => saves.promise)

      const reloading = actions[kind]()
      source.path = '/designs/copy.fig'
      saves.resolve(undefined)
      await reloading

      expect(begin).not.toHaveBeenCalled()
    }
  )

  test('keeps an edit made while a clean document is read again, and offers to reload', async () => {
    vi.spyOn(fig, 'stopFigReaderWorker').mockReturnValue(undefined)
    vi.spyOn(reloadSource, 'readReloadSource').mockResolvedValue(new SceneGraph())
    const edits = { unsaved: false }
    const replaced = vi.fn()
    vi.spyOn(importedDocument, 'applyImportedDocument').mockImplementation(
      async (_editor, _imported, _load, options) => {
        edits.unsaved = true
        options?.beforeReplace?.()
        replaced()
        options?.afterReplace?.()
      }
    )
    const { actions, load } = reloadHarness(() => edits.unsaved, { path: '/designs/design.fig' })

    await actions.reloadFromDisk()

    expect(replaced).not.toHaveBeenCalled()
    expect(load.fail).not.toHaveBeenCalled()
    expect(load.complete).not.toHaveBeenCalled()
    expect(load.cancel).toHaveBeenCalledWith('retained-document')
    expect(toast.toasts.value).toHaveLength(1)
  })

  test('keeps edits made while a confirmed reload is preparing the page', async () => {
    vi.spyOn(fig, 'stopFigReaderWorker').mockReturnValue(undefined)
    vi.spyOn(reloadSource, 'readReloadSource').mockResolvedValue(new SceneGraph())
    const saved = vi.fn()
    const { actions, edit, load } = reloadHarness(true, { path: '/designs/design.fig' }, saved)
    const replaced = vi.fn()
    vi.spyOn(importedDocument, 'applyImportedDocument').mockImplementation(
      async (_editor, _imported, _load, options) => {
        edit()
        options?.beforeReplace?.()
        replaced()
        options?.afterReplace?.()
      }
    )
    await actions.reload()
    expect(replaced).not.toHaveBeenCalled()
    expect(saved).not.toHaveBeenCalled()
    expect(load.complete).not.toHaveBeenCalled()
    expect(load.cancel).toHaveBeenCalledWith('retained-document')
    expect(toast.toasts.value).toHaveLength(1)
  })

  test('applies a pending reload when an edit is undone before it replaces the graph', async () => {
    vi.spyOn(fig, 'stopFigReaderWorker').mockReturnValue(undefined)
    vi.spyOn(reloadSource, 'readReloadSource').mockResolvedValue(new SceneGraph())
    const edits = { unsaved: false }
    const saved = vi.fn()
    const { actions, edit } = reloadHarness(
      () => edits.unsaved,
      { path: '/designs/design.fig' },
      saved
    )
    const replaced = vi.fn()
    vi.spyOn(importedDocument, 'applyImportedDocument').mockImplementation(
      async (_editor, _imported, _load, options) => {
        edit()
        edits.unsaved = true
        edit()
        edits.unsaved = false
        options?.beforeReplace?.()
        replaced()
        options?.afterReplace?.()
      }
    )
    vi.spyOn(reloadState, 'restoreReloadState').mockResolvedValue(undefined)
    await actions.reloadFromDisk()
    expect(replaced).toHaveBeenCalledTimes(1)
    expect(saved).toHaveBeenCalledTimes(1)
    expect(toast.toasts.value).toHaveLength(0)
  })

  test('does not replace the graph with a disk read overtaken by an in-place save', async () => {
    vi.spyOn(fig, 'stopFigReaderWorker').mockReturnValue(undefined)
    vi.spyOn(reloadSource, 'readReloadSource').mockResolvedValue(new SceneGraph())
    const saved = vi.fn()
    const { actions, wrote, load } = reloadHarness(false, { path: '/designs/design.fig' }, saved)
    const replaced = vi.fn()
    vi.spyOn(importedDocument, 'applyImportedDocument').mockImplementation(
      async (_editor, _imported, _load, options) => {
        wrote()
        options?.beforeReplace?.()
        replaced()
        options?.afterReplace?.()
      }
    )
    await actions.reloadFromDisk()
    expect(replaced).not.toHaveBeenCalled()
    expect(saved).not.toHaveBeenCalled()
    expect(load.complete).not.toHaveBeenCalled()
    expect(load.cancel).toHaveBeenCalledWith('retained-document')
    expect(toast.toasts.value).toHaveLength(0)
  })

  test('keeps unsaved edits and offers to reload, which discards them', async () => {
    const stop = vi.spyOn(fig, 'stopFigReaderWorker').mockReturnValue(undefined)
    const { actions, begin } = reloadHarness(true)

    await actions.reloadFromDisk()

    expect(begin).not.toHaveBeenCalled()
    expect(stop).not.toHaveBeenCalled()
    const [offer] = toast.toasts.value
    expect(offer).toMatchObject({ variant: 'warning', sticky: true })
    expect(offer?.message).toContain('Design')
    offer?.action?.run(offer.id)
    await Bun.sleep(0)
    expect(begin).toHaveBeenCalledTimes(1)
    expect(stop).toHaveBeenCalledTimes(1)
    expect(toast.toasts.value).toHaveLength(0)
  })

  test('drops an offer for a file the document has since left', async () => {
    vi.spyOn(fig, 'stopFigReaderWorker').mockReturnValue(undefined)
    const source = { path: '/designs/original.fig' as string | null }
    const { actions, begin } = reloadHarness(true, source)

    await actions.reloadFromDisk()
    source.path = '/designs/copy.fig'
    const [offer] = toast.toasts.value
    offer?.action?.run(offer.id)
    await Bun.sleep(0)

    expect(begin).not.toHaveBeenCalled()
    expect(toast.toasts.value).toHaveLength(0)
  })
})
