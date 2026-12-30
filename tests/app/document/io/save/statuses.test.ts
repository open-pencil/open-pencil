import { afterEach, describe, expect, test, vi } from 'bun:test'

import { createDefaultEditorState } from '@open-pencil/core'
import { SceneGraph } from '@open-pencil/scene-graph'
import { createDeferred } from '@open-pencil/std/async'

import { CLOUD_STORAGE_PROVIDER_ID } from '@/app/cloud/sessions/token'
import { createSaveActions } from '@/app/document/io/save/actions'
import type { StorageLayerStatus } from '@/app/integrations/storage/types'
import * as persist from '@/app/storage/sync/persist'

afterEach(() => {
  vi.restoreAllMocks()
})

function fileStream(): ReadableStream<Uint8Array> {
  return new ReadableStream({
    start(controller) {
      controller.enqueue(new Uint8Array([1]))
      controller.close()
    }
  })
}

/** A Cloud document with one layer Ready for dev, whose export takes until `exported` resolves. */
function cloudDocument() {
  const graph = new SceneGraph()
  const card = graph.createNode('FRAME', graph.getPages()[0].id, {
    name: 'Card',
    status: 'ready-for-dev'
  })
  const exported = createDeferred<ReadableStream<Uint8Array>>()
  const sent: (StorageLayerStatus[] | undefined)[] = []
  vi.spyOn(persist, 'persistStorageCanvasLocally').mockImplementation(async (options) => {
    sent.push(options.statuses)
    return { revision: 1, base: { localRevision: 1, remoteRevision: null } }
  })
  const actions = createSaveActions({
    state: { ...createDefaultEditorState('page'), documentName: 'Design' },
    version: () => 1,
    buildFigStream: async () => ({ stream: await exported.promise, roomId: null }),
    runSave: (save) => save(),
    withSaveTarget: (plan, save) => {
      plan()
      return save()
    },
    getFilePath: () => null,
    setFilePath: vi.fn(),
    getFileHandle: () => null,
    setFileHandle: vi.fn(),
    getDownloadName: () => null,
    setDownloadName: vi.fn(),
    getStorageBinding: () => ({ providerId: CLOUD_STORAGE_PROVIDER_ID, documentId: 'doc' }),
    setStorageBinding: vi.fn(),
    getStorageSaveBase: () => null,
    setStorageSaveBase: vi.fn(),
    getStorageSaveRoom: () => null,
    getDocumentKeeper: () => null,
    setDocumentKeeper: vi.fn(),
    hasWritableSource: () => true,
    setSourceIdentity: vi.fn(),
    setSavedVersion: vi.fn(),
    setLastWriteTime: vi.fn(),
    startWatchingFile: vi.fn(),
    listStatuses: (list) => list(graph)
  })
  const ready = [
    { id: card.id, name: 'Card', status: { id: 'ready-for-dev', name: 'Ready for dev' } }
  ]
  return { actions, exported, graph, card, sent, ready }
}

describe('a save to Cloud', () => {
  test('sends the statuses the saved document has', async () => {
    const { actions, exported, sent, ready } = cloudDocument()
    exported.resolve(fileStream())
    expect(await actions.saveFigFileInPlace()).toBe(true)
    expect(sent).toEqual([ready])
  })

  test('sends the statuses its export started with when one changes meanwhile', async () => {
    for (const save of ['saveFigFileInPlace', 'writeDocument'] as const) {
      const { actions, exported, graph, card, sent, ready } = cloudDocument()
      const saving =
        save === 'saveFigFileInPlace' ? actions.saveFigFileInPlace() : actions.writeDocument(1)
      graph.updateNode(card.id, { status: 'completed' })
      exported.resolve(fileStream())
      await saving
      expect(sent).toEqual([ready])
      vi.restoreAllMocks()
    }
  })
})
