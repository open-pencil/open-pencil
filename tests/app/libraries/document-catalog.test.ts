import { expect, test } from 'bun:test'

import 'fake-indexeddb/auto'

import { SceneGraph } from '@open-pencil/scene-graph'

import { createEditorStore } from '@/app/editor/session/create'
import type { LibraryObjectStore } from '@/app/integrations/storage'
import { documentCatalog } from '@/app/libraries/catalog/document'
import { RoutedLibraryCatalog } from '@/app/libraries/catalog/routed'
import { StorageLibraryCatalog } from '@/app/libraries/catalog/storage'
import { LibraryService } from '@/app/libraries/service'

import { isolatedLibraryCache } from '#tests/helpers/libraries/cache'

class MemoryObjects implements LibraryObjectStore {
  readonly values = new Map<string, Uint8Array>()
  async getObject(key: string) {
    return this.values.get(key) ?? null
  }
  async putObject(key: string, bytes: Uint8Array) {
    this.values.set(key, new Uint8Array(bytes))
  }
  async listObjects(prefix: string) {
    return [...this.values]
      .filter(([key]) => key.startsWith(prefix))
      .map(([key, value]) => ({ key, size: value.byteLength, etag: null }))
  }
}

/** A workspace's catalog holding one library with one component. */
async function workspace(libraryId: string) {
  const catalog = new StorageLibraryCatalog(new MemoryObjects())
  const graph = new SceneGraph()
  graph.createNode('COMPONENT', graph.getPages()[0].id, {
    name: libraryId,
    componentKey: libraryId
  })
  const revision = await catalog.publishRevision({ libraryId, name: libraryId, graph })
  return { catalog, revision }
}

test('a document’s tools read its own workspace’s libraries while the panels follow another', async () => {
  const first = await workspace('first-library')
  const second = await workspace('second-library')
  const routed = new RoutedLibraryCatalog(isolatedLibraryCache())
  const service = new LibraryService(routed)
  const firstDocument = createEditorStore()
  const secondDocument = createEditorStore()
  service.readDocumentsWith((editor, catalog) =>
    catalog.forWorkspace(editor === firstDocument ? first.catalog : second.catalog)
  )
  // The libraries panel follows the second document's workspace, as when that tab came to the front.
  routed.useRemote('cloud', second.catalog)

  const tools = documentCatalog(service, firstDocument)
  expect((await tools.listLibraries()).map((library) => library.libraryId)).toEqual([
    'first-library'
  ])
  const [asset] = await tools.listComponents({})
  expect(asset?.libraryId).toBe('first-library')

  const inserted = await tools.insertComponent({
    libraryId: 'first-library',
    revisionId: first.revision.manifest.revisionId,
    assetKey: asset?.asset.key ?? ''
  })
  expect(firstDocument.graph.getNode(inserted.id)).toBeDefined()
  expect(secondDocument.graph.getNode(inserted.id)).toBeUndefined()

  firstDocument.dispose()
  secondDocument.dispose()
})
