import { expect, test } from 'bun:test'

import 'fake-indexeddb/auto'

import { MemoryLibraryCatalog } from '@open-pencil/core/library'
import { SceneGraph } from '@open-pencil/scene-graph'
import { createDeferred } from '@open-pencil/std/async'

import {
  setActiveEditorStore,
  useActiveEditorStoreRef,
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

/** A library with one component, at a first version and a second one changing its width. */
async function publishTwice(catalog: MemoryLibraryCatalog, libraryId: string) {
  const version = (width: number) => {
    const graph = new SceneGraph()
    graph.createNode('COMPONENT', graph.getPages()[0].id, {
      name: libraryId,
      componentKey: libraryId,
      width
    })
    return graph
  }
  const first = await catalog.publishRevision({ libraryId, name: libraryId, graph: version(80) })
  return async () => {
    await catalog.publishRevision({
      libraryId,
      name: libraryId,
      graph: version(120),
      previousRevisionId: first.manifest.revisionId
    })
  }
}

test('an update reads from the document it updates while another document is read', async () => {
  const firstCatalog = new MemoryLibraryCatalog()
  const later = [await publishTwice(firstCatalog, 'a'), await publishTwice(firstCatalog, 'b')]
  const service = new LibraryService(undefined, isolatedLibraryCache())
  const updated = createEditorStore()
  const other = createEditorStore()
  service.places.useWorkspaces((editor) => ({
    catalog: editor === updated ? firstCatalog : new MemoryLibraryCatalog(),
    location: {
      kind: 'cloud',
      origin: 'https://cloud.example.com',
      workspaceId: editor === updated ? 'first' : 'second'
    }
  }))
  await service.refresh(updated)
  const instances = []
  for (const libraryId of ['a', 'b']) {
    await service.enable(updated, libraryId)
    const [asset] = await service.listComponents({ libraryId }, updated)
    instances.push(
      await service.insertComponent(
        { libraryId, revisionId: asset?.revisionId, assetKey: libraryId },
        updated
      )
    )
  }
  for (const publish of later) await publish()
  await service.refresh(updated)

  // The other document is read while the update waits for its first library.
  const waiting = createDeferred<undefined>()
  const read = firstCatalog.getRevision.bind(firstCatalog)
  let held = false
  firstCatalog.getRevision = async (libraryId, revisionId) => {
    if (!held && libraryId === 'a') {
      held = true
      await waiting.promise
    }
    return read(libraryId, revisionId)
  }
  const update = service.applyAllUpdates(updated)
  await service.refresh(other)
  waiting.resolve(undefined)
  await update

  for (const { id } of instances) expect(updated.graph.getNode(id)?.width).toBe(120)
  updated.dispose()
  other.dispose()
})

test('a document’s catalog stays its own though first asked for through the active tab', () => {
  const service = new LibraryService(undefined, isolatedLibraryCache())
  const first = createEditorStore()
  const second = createEditorStore()
  const active = useActiveEditorStoreRef()
  const before = active.value
  try {
    setActiveEditorStore(first)
    // Manage libraries asks through a stand-in that follows whichever tab is in front.
    service.catalogOf(useEditorStore())
    setActiveEditorStore(second)
    const catalog = service.catalogOf(first)
    expect(catalog).toBeInstanceOf(DocumentLibraryCatalog)
    expect(catalog instanceof DocumentLibraryCatalog && catalog.editor).toBe(first)
  } finally {
    active.value = before
    first.dispose()
    second.dispose()
  }
})
