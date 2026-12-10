import { describe, expect, test } from 'bun:test'

import 'fake-indexeddb/auto'

import { readSourceLibraryPublication } from '@open-pencil/core/library'
import { SceneGraph } from '@open-pencil/scene-graph'

import { createEditorStore } from '@/app/editor/session'
import type { LibraryObjectStore } from '@/app/integrations/storage'
import { RoutedLibraryCatalog } from '@/app/libraries/catalog/routed'
import { StorageLibraryCatalog } from '@/app/libraries/catalog/storage'
import { LibraryService } from '@/app/libraries/service'

import { isolatedLibraryCache } from '#tests/helpers/libraries/cache'

/** A storage bucket that answers conditional writes, as the S3 adapter does. */
class MemoryObjects implements LibraryObjectStore {
  readonly values = new Map<string, Uint8Array>()
  readonly etags = new Map<string, string>()
  #version = 0

  async getObject(key: string) {
    return this.values.get(key) ?? null
  }

  async getObjectValue(key: string) {
    return { bytes: await this.getObject(key), etag: this.etags.get(key) ?? null }
  }

  async putObject(
    key: string,
    bytes: Uint8Array,
    _contentType?: string,
    options?: { ifMatch?: string; ifNoneMatch?: '*' }
  ) {
    const current = this.etags.get(key)
    if (options?.ifNoneMatch === '*' && current) throw new Error('revision conflict')
    if (options?.ifMatch && options.ifMatch !== current) throw new Error('revision conflict')
    this.values.set(key, new Uint8Array(bytes))
    this.#version += 1
    this.etags.set(key, `etag-${this.#version}`)
  }

  async listObjects(prefix: string) {
    return [...this.values]
      .filter(([key]) => key.startsWith(prefix))
      .map(([key, value]) => ({ key, size: value.byteLength, etag: null }))
  }
}

function sourceGraph() {
  const graph = new SceneGraph()
  graph.createNode('COMPONENT', graph.getPages()[0].id, { name: 'Button', componentKey: 'button' })
  return graph
}

function setup() {
  const service = new LibraryService(new RoutedLibraryCatalog(isolatedLibraryCache()))
  const storage = new StorageLibraryCatalog(new MemoryObjects())
  return {
    service,
    storage,
    useLocal: () => service.useLocalCatalog({ remember: false }),
    useStorage: () => service.useRemoteCatalog('storage', storage)
  }
}

const library = { libraryId: 'design-system', name: 'Design system' }
const everything = { ...library, selectedAssetKeys: new Set(['button']) }

describe('publishing a document to another library source', () => {
  test('publishes to storage a library first published in this browser', async () => {
    const { service, storage, useLocal, useStorage } = setup()
    const editor = createEditorStore(sourceGraph())
    useLocal()
    await service.publishSelected(editor, everything)

    useStorage()
    const discovered = await service.discoverPublicationChanges(editor)
    expect(discovered.publication?.libraryId).toBe('design-system')
    expect(discovered.changes.map((change) => `${change.kind}:${change.asset.key}`)).toEqual([
      'added:button'
    ])
    const published = await service.publishSelected(editor, everything)
    expect(published.manifest.previousRevisionId).toBeNull()
    expect((await storage.listLibraries()).map((summary) => summary.latestRevisionId)).toEqual([
      published.manifest.revisionId
    ])
    expect(readSourceLibraryPublication(editor.graph)).toMatchObject({
      revisionId: published.manifest.revisionId,
      catalogSource: 'storage'
    })
  })

  test('follows the source’s own newest revision on returning to it', async () => {
    const { service, useLocal, useStorage } = setup()
    const editor = createEditorStore(sourceGraph())
    useStorage()
    const inStorage = await service.publishSelected(editor, everything)
    useLocal()
    const inBrowser = await service.publishSelected(editor, everything)
    expect(inBrowser.manifest.previousRevisionId).toBeNull()

    const button = [...editor.graph.getAllNodes()].find((node) => node.componentKey === 'button')
    if (!button) throw new Error('The source has no button')
    editor.graph.updateNode(button.id, { width: 200 })
    useStorage()
    const next = await service.publishSelected(editor, everything)
    expect(next.manifest.previousRevisionId).toBe(inStorage.manifest.revisionId)
  })
})
