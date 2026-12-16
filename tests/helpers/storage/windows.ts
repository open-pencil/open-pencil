import { afterEach, beforeAll, beforeEach, expect, mock, spyOn } from 'bun:test'

import { exportFigFile, parseFigFile } from '@open-pencil/core/io/formats/fig'
import { initCodec } from '@open-pencil/kiwi/fig/codec'
import { SceneGraph } from '@open-pencil/scene-graph'

import { createEditorStore, type EditorStore } from '@/app/editor/session'
import type { StorageDocumentBinding, StorageLocation } from '@/app/integrations/storage'
import type { LocalCanvasStore } from '@/app/storage/local-store'
import { getOutbox, readStorageConflict } from '@/app/storage/sync'
import * as show from '@/app/tabs/open/show'
import { readStorageDocument } from '@/app/tabs/open/storage'

import {
  installRevisionedStorage,
  resetRevisionedStorage,
  type RevisionedProvider
} from '#tests/helpers/storage/revisions'

export const location: StorageLocation = {
  providerId: 'test-provider',
  profileId: 'server-a',
  containerId: 'workspace-1'
}
/** A Cloud document's ID is a UUID, which its room's relay requires. */
export const binding: StorageDocumentBinding = {
  ...location,
  documentId: '6d6f8a1e-3c2b-4f5a-9e7d-1b2c3d4e5f60'
}

/** What `setOnline` replaced, which `restoreOnline` puts back. */
let replaced: { createdNavigator: boolean; onLine: PropertyDescriptor | undefined } | null = null

/**
 * Whether the device is online, as the sync engine reads it from `navigator`; a runtime without
 * one gets a stand-in. `restoreOnline` puts back what this replaced.
 */
export function setOnline(online: boolean) {
  if (!replaced) {
    const createdNavigator = !('navigator' in globalThis)
    if (createdNavigator) {
      Object.defineProperty(globalThis, 'navigator', { configurable: true, value: {} })
    }
    replaced = { createdNavigator, onLine: Object.getOwnPropertyDescriptor(navigator, 'onLine') }
  }
  Object.defineProperty(navigator, 'onLine', { configurable: true, get: () => online })
}

/** Puts back the `navigator` and its `onLine` that `setOnline` replaced, if it did. */
export function restoreOnline() {
  if (!replaced) return
  if (replaced.createdNavigator) Reflect.deleteProperty(globalThis, 'navigator')
  else if (replaced.onLine) Object.defineProperty(navigator, 'onLine', replaced.onLine)
  else Reflect.deleteProperty(navigator, 'onLine')
  replaced = null
}

/** The names of the frames on the first page of the `.fig` in `bytes`. */
export async function framesIn(bytes: number[]): Promise<string[]> {
  const graph = await parseFigFile(new Uint8Array(bytes).buffer)
  const page = graph.getPages()[0]
  return page ? graph.getChildren(page.id).map((node) => node.name) : []
}

/** The names of the frames `window` shows on its page, which each save adds one of. */
export function frameNames(window: EditorStore): string[] {
  return window.graph.getChildren(window.state.currentPageId).map((node) => node.name)
}

/**
 * Editor windows of one stored document on this device, its revision r1 stored by the provider
 * before each test: the device's copy, the provider, and what windows do with them.
 */
export function useStorageWindows() {
  let store: LocalCanvasStore
  let provider: RevisionedProvider
  const windows: EditorStore[] = []

  beforeAll(async () => {
    await initCodec()
  })

  beforeEach(async () => {
    // A tab shows what it reloads without a canvas: the graph and its page go in, then its source.
    spyOn(show, 'showImportedGraph').mockImplementation(async (tab, graph, prepare) => {
      tab.replaceGraph(graph)
      await tab.loadPageNodes(tab.state.currentPageId)
      await prepare?.()
    })
    ;({ store, provider } = installRevisionedStorage(location))
    provider.saveElsewhere(binding.documentId, await exportFigFile(new SceneGraph()))
  })

  afterEach(() => {
    mock.restore()
    for (const window of windows.splice(0)) window.dispose()
    restoreOnline()
    resetRevisionedStorage()
  })

  return {
    get store() {
      return store
    },
    get provider() {
      return provider
    },
    /** Forgets the open windows, as a restart closes them. */
    closeWindows() {
      for (const window of windows.splice(0)) window.dispose()
    },
    /**
     * An editor window that opens the stored document as a tab does: listed, read, decoded, and
     * then bound to the document with the base the bytes came with.
     */
    async openWindow(): Promise<EditorStore> {
      const listed = await provider.adapter.listDocuments()
      const document = listed.find((candidate) => candidate.id === binding.documentId)
      if (!document) throw new Error('The document is not listed')
      const reading = createEditorStore(new SceneGraph())
      const load = reading.preparationController.begin({ kind: 'storage-open', subject: 'Design' })
      const content = await readStorageDocument(binding, { ...document, name: 'Design' }, load)
      load.complete()
      reading.dispose()
      const window = createEditorStore(await parseFigFile(content.bytes.slice().buffer))
      windows.push(window)
      window.setStorageDocumentSource(binding, 'Design', content.base)
      return window
    },
    /** An edit in `window`, then a save, as autosave makes; the bytes it wrote to the copy. */
    async editAndSave(window: EditorStore, name: string): Promise<number[]> {
      window.graph.createNode('FRAME', window.state.currentPageId, { name, width: 10, height: 10 })
      window.markDocumentChanged()
      expect(await window.saveFigFile()).toBe(true)
      return [...((await store.readFig(binding.documentId)) ?? [])]
    },
    /** The bytes of the provider's current revision. */
    stored: () => [...(provider.documents.get(binding.documentId)?.bytes ?? [])],
    /** The bytes of this device's copy. */
    local: async () => [...((await store.readFig(binding.documentId)) ?? [])],
    keptSaves: async () => (await store.listKeptSaves()).length,
    /** The document's conflict as a choice offered now is for, or null when it has none. */
    conflict: () => readStorageConflict(binding.documentId),
    queued: async () => (await getOutbox().list()).length,
    /** The revision each upload built on, in order. */
    bases: () => provider.writes.map((write) => write.base)
  }
}
