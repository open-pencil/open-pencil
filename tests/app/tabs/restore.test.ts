import { afterEach, beforeEach, describe, expect, test, vi } from 'bun:test'

import * as figModule from '@open-pencil/core/io/formats/fig'
import { SceneGraph } from '@open-pencil/scene-graph'
import { createDeferred } from '@open-pencil/std/async'
import { expectDefined } from '@open-pencil/test-support/assert'

import { getRecoveryStore, resetRecoveryStoreForTests } from '@/app/document/recovery'
import { createMemoryRecoveryStore } from '@/app/document/recovery/memory'
import * as recoverySession from '@/app/document/recovery/session'
import { toast } from '@/app/shell/ui'
import {
  closeTab,
  createHomeTab,
  createTab,
  discardRecoverySnapshot,
  getActiveStore,
  getTabsSnapshot,
  openFileInNewTab,
  RecoveryCopyUnavailableError,
  restoreRecoverySnapshot,
  tabCount
} from '@/app/tabs'
import { refreshRecoverableSnapshots } from '@/app/tabs/recovery'

import { settle, useAutomationHandlerGlobals } from '#tests/helpers/automation/handlers'

useAutomationHandlerGlobals()

describe('restoring a recovery copy', () => {
  beforeEach(() => {
    vi.spyOn(figModule, 'readFigFile').mockResolvedValue(new SceneGraph())
    createTab()
  })

  afterEach(() => {
    toast.toasts.value = []
    resetRecoveryStoreForTests()
  })

  test('a failed recovery restore closes its tab and keeps the snapshot', async () => {
    resetRecoveryStoreForTests(createMemoryRecoveryStore())
    await getRecoveryStore().write({
      id: 'broken',
      sessionId: 'crashed-session',
      documentName: 'Broken',
      figBytes: new Uint8Array([1])
    })
    ;(figModule.readFigFile as ReturnType<typeof vi.fn>).mockRejectedValueOnce(
      new Error('read failed')
    )
    const home = createHomeTab()
    const count = tabCount()

    await expect(restoreRecoverySnapshot('broken')).rejects.toThrow('read failed')

    expect(tabCount()).toBe(count)
    expect(getActiveStore()).toBe(home.store)
    expect((await getRecoveryStore().read('broken'))?.sessionId).toBe('crashed-session')
    resetRecoveryStoreForTests()
  })

  test('restoring a copy again while it opens shares its tab', async () => {
    resetRecoveryStoreForTests(createMemoryRecoveryStore())
    await getRecoveryStore().write({
      id: 'draft',
      sessionId: 'closed',
      documentName: 'Draft',
      figBytes: new Uint8Array([1])
    })
    createHomeTab()
    const count = tabCount()
    const both = Promise.all([restoreRecoverySnapshot('draft'), restoreRecoverySnapshot('draft')])

    await settle(both)

    const [first, second] = await both
    expect(first === second).toBe(true)
    expect(first.getRecoveryId()).toBe('draft')
    expect(tabCount()).toBe(count + 1)
  })

  test('Home stops listing a copy as soon as its tab opens', async () => {
    resetRecoveryStoreForTests(createMemoryRecoveryStore())
    await getRecoveryStore().write({
      id: 'loading',
      sessionId: 'closed',
      documentName: 'Draft',
      figBytes: new Uint8Array([1])
    })
    const reading = createDeferred<undefined>()
    const bytes = createDeferred<SceneGraph>()
    ;(figModule.readFigFile as ReturnType<typeof vi.fn>).mockImplementationOnce(() => {
      reading.resolve(undefined)
      return bytes.promise
    })
    createHomeTab()
    expect((await refreshRecoverableSnapshots()).map(({ id }) => id)).toEqual(['loading'])

    const restore = restoreRecoverySnapshot('loading')
    await reading.promise
    expect(await refreshRecoverableSnapshots()).toEqual([])

    bytes.resolve(new SceneGraph())
    await settle(restore)
  })

  test('leaves a copy another running window has', async () => {
    resetRecoveryStoreForTests(createMemoryRecoveryStore())
    await getRecoveryStore().write({
      id: 'draft',
      sessionId: 'other-window',
      documentName: 'Draft',
      figBytes: new Uint8Array([1])
    })
    const states = vi
      .spyOn(recoverySession, 'recoverySessionStates')
      .mockResolvedValue({ live: new Set(['other-window']), crashed: new Set() })
    const count = tabCount()

    try {
      await expect(restoreRecoverySnapshot('draft')).rejects.toThrow(RecoveryCopyUnavailableError)
      await expect(discardRecoverySnapshot('draft')).rejects.toThrow(RecoveryCopyUnavailableError)
    } finally {
      states.mockRestore()
    }

    expect(tabCount()).toBe(count)
    expect((await getRecoveryStore().read('draft'))?.sessionId).toBe('other-window')
  })

  test('restores different copies at once in tabs of their own', async () => {
    resetRecoveryStoreForTests(createMemoryRecoveryStore())
    for (const id of ['sketch', 'spec']) {
      await getRecoveryStore().write({
        id,
        sessionId: 'closed',
        documentName: id,
        figBytes: new Uint8Array([1])
      })
    }
    ;(figModule.readFigFile as ReturnType<typeof vi.fn>).mockImplementation(
      async () => new SceneGraph()
    )
    createHomeTab()
    const count = tabCount()
    const both = Promise.all([restoreRecoverySnapshot('sketch'), restoreRecoverySnapshot('spec')])

    await settle(both)

    expect((await both).map((store) => store.getRecoveryId())).toEqual(['sketch', 'spec'])
    expect(tabCount()).toBe(count + 2)
  })

  test('opens a file beside a restored Untitled copy, never over it', async () => {
    resetRecoveryStoreForTests(createMemoryRecoveryStore())
    await getRecoveryStore().write({
      id: 'draft',
      sessionId: 'left-to-sign-up',
      documentName: 'Untitled',
      figBytes: new Uint8Array([1])
    })
    await settle(restoreRecoverySnapshot('draft'))
    const draft = getActiveStore()
    const count = tabCount()

    await settle(openFileInNewTab(new File([], 'design.fig'), { path: '/tmp/after-draft.fig' }))

    expect(tabCount()).toBe(count + 1)
    expect(getActiveStore() === draft).toBe(false)
    expect(draft.getRecoveryId()).toBe('draft')
    resetRecoveryStoreForTests()
  })

  /** A copy of `file`, a browser file changed at `modified`, as an earlier session left it. */
  async function leaveCopyOf(file: FileSystemFileHandle, modified: number): Promise<void> {
    resetRecoveryStoreForTests(createMemoryRecoveryStore())
    await getRecoveryStore().write({
      id: 'draft',
      sessionId: 'closed',
      documentName: 'Design',
      source: { path: null, handle: file, modified },
      figBytes: new Uint8Array([1])
    })
  }

  function fileHandle(name: string, modified: () => number): FileSystemFileHandle {
    const handle = {
      kind: 'file',
      name,
      isSameEntry: async (other: FileSystemFileHandle) => other === handle,
      getFile: async () => new File([], name, { lastModified: modified() })
    } as FileSystemFileHandle
    return handle
  }

  test('restores a copy of a saved document to its file, unsaved', async () => {
    const file = fileHandle('design.fig', () => 1000)
    await leaveCopyOf(file, 1000)

    await settle(restoreRecoverySnapshot('draft'))
    const draft = getActiveStore()
    const count = tabCount()

    expect(draft.getSourceIdentity().handle).toBe(file)
    expect(draft.state.documentName).toBe('Design')
    expect(draft.hasUnsavedChanges()).toBe(true)
    expect(draft.getRecoveryId()).toBe('draft')
    expect(await getRecoveryStore().read('draft')).not.toBeNull()
    expect(toast.toasts.value).toEqual([])

    // The file opened again is the restored tab.
    await settle(openFileInNewTab(new File([], 'design.fig'), { handle: file }))
    expect(tabCount()).toBe(count)
    expect(getActiveStore()).toBe(draft)
    await closeTab(expectDefined(getTabsSnapshot().at(-1), 'draft tab').id, 'discard')
    resetRecoveryStoreForTests()
  })

  test('offers to reload a restored copy whose file changed since', async () => {
    const file = fileHandle('design.fig', () => 2000)
    await leaveCopyOf(file, 1000)

    await settle(restoreRecoverySnapshot('draft'))

    expect(getActiveStore().getSourceIdentity().handle).toBe(file)
    expect(getActiveStore().hasUnsavedChanges()).toBe(true)
    expect(toast.toasts.value.map((shown) => shown.variant)).toEqual(['warning'])
    await closeTab(expectDefined(getTabsSnapshot().at(-1), 'draft tab').id, 'discard')
    resetRecoveryStoreForTests()
  })

  test('restores a copy whose file is gone as a document of its own', async () => {
    const gone = fileHandle('design.fig', () => {
      throw new DOMException('gone', 'NotFoundError')
    })
    await leaveCopyOf(gone, 1000)

    await settle(restoreRecoverySnapshot('draft'))

    expect(getActiveStore().getSourceIdentity()).toEqual({ handle: null, path: null })
    expect(getActiveStore().hasUnsavedChanges()).toBe(true)
    resetRecoveryStoreForTests()
  })
})
