import { expect, test } from 'bun:test'

import 'fake-indexeddb/auto'

import { MemoryLibraryCatalog } from '@open-pencil/core/library'
import { SceneGraph } from '@open-pencil/scene-graph'

import {
  getActiveEditorStoreOrNull,
  setActiveEditorStore,
  useEditorStore
} from '@/app/editor/active-store'
import { createEditorStore } from '@/app/editor/session/create'
import { DocumentLibraryCatalog, documentCatalog } from '@/app/libraries/catalog/document'
import { LibraryService } from '@/app/libraries/service'

import { isolatedLibraryCache } from '#tests/helpers/libraries/cache'

/** A workspace's catalog holding one library with one component. */
async function workspace(libraryId: string) {
  const catalog = new MemoryLibraryCatalog()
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
  const service = new LibraryService(undefined, isolatedLibraryCache())
  const firstDocument = createEditorStore()
  const secondDocument = createEditorStore()
  service.places.useWorkspaces((editor) => ({
    catalog: editor === firstDocument ? first.catalog : second.catalog,
    location: {
      kind: 'cloud',
      origin: 'https://cloud.example.com',
      workspaceId: editor === firstDocument ? 'first' : 'second'
    }
  }))
  // The libraries panel follows the second document, as when that tab came to the front.
  await service.refresh(secondDocument)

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
  // Inserting from a library it did not use yet keeps where the document found it.
  expect(firstDocument.graph.enabledLibraries.get('first-library')?.location).toEqual({
    kind: 'cloud',
    origin: 'https://cloud.example.com',
    workspaceId: 'first'
  })

  firstDocument.dispose()
  secondDocument.dispose()
})

test('a document’s catalog stays its own though first asked for through the active tab', () => {
  const service = new LibraryService(undefined, isolatedLibraryCache())
  const first = createEditorStore()
  const second = createEditorStore()
  const before = getActiveEditorStoreOrNull()
  try {
    setActiveEditorStore(first)
    // Manage libraries asks through a stand-in that follows whichever tab is in front.
    service.catalogOf(useEditorStore())
    setActiveEditorStore(second)
    const catalog = service.catalogOf(first)
    expect(catalog).toBeInstanceOf(DocumentLibraryCatalog)
    expect(catalog instanceof DocumentLibraryCatalog && catalog.editor).toBe(first)
  } finally {
    if (before) setActiveEditorStore(before)
    first.dispose()
    second.dispose()
  }
})
