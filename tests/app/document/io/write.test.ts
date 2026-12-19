import { afterEach, describe, expect, test, vi } from 'bun:test'

import { SceneGraph } from '@open-pencil/scene-graph'
import { createDeferred } from '@open-pencil/std/async'

import { CLOUD_STORAGE_PROVIDER_ID } from '@/app/cloud/sessions/token'
import { createDocumentWriter } from '@/app/document/io/write'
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

/** A Cloud document with one layer Ready for dev, saved by a writer that lists its statuses. */
function cloudDocument() {
  const graph = new SceneGraph()
  const card = graph.createNode('FRAME', graph.getPages()[0].id, {
    name: 'Card',
    status: 'ready-for-dev'
  })
  let revision = 1
  const sent: (StorageLayerStatus[] | undefined)[] = []
  vi.spyOn(persist, 'persistStorageCanvasLocally').mockImplementation(async (options) => {
    sent.push(options.statuses)
    return { revision: 1 }
  })
  const writeFile = createDocumentWriter({
    state: { documentName: 'Design' },
    getFilePath: () => null,
    getFileHandle: () => null,
    getStorageBinding: () => ({ providerId: CLOUD_STORAGE_PROVIDER_ID, documentId: 'doc' }),
    getDocumentKeeper: () => null,
    getDownloadName: () => null,
    setSavedVersion: () => undefined,
    setLastWriteTime: () => undefined,
    currentVersion: () => revision,
    listStatuses: (list) => list(graph)
  })
  /** Marks the layer Completed, as an edit that bumps the document's revision. */
  const complete = () => {
    graph.updateNode(card.id, { status: 'completed' })
    revision += 1
  }
  return { card, sent, writeFile, complete, revision: () => revision }
}

describe('a save to Cloud', () => {
  test('sends the statuses the saved document has', async () => {
    const { card, sent, writeFile, revision } = cloudDocument()
    await writeFile(fileStream(), revision())
    expect(sent).toEqual([
      [{ id: card.id, name: 'Card', status: { id: 'ready-for-dev', name: 'Ready for dev' } }]
    ])
  })

  test('sends none when a status changed while its file was being exported', async () => {
    const { sent, writeFile, complete, revision } = cloudDocument()
    const exported = createDeferred<ReadableStream<Uint8Array>>()
    const version = revision()
    const saving = exported.promise.then((stream) => writeFile(stream, version))
    // The file holds Ready for dev; the layer is Completed by the time the save lists statuses.
    complete()
    exported.resolve(fileStream())
    await saving
    expect(sent).toEqual([undefined])
  })
})
