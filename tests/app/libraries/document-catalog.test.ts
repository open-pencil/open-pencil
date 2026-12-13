import { afterEach, expect, test, vi } from 'bun:test'

import 'fake-indexeddb/auto'
import { isEqual } from 'es-toolkit'

import { MemoryLibraryCatalog, type LibraryCatalog } from '@open-pencil/core/library'
import { SceneGraph } from '@open-pencil/scene-graph'
import { createDeferred } from '@open-pencil/std/async'
import { expectDefined } from '@open-pencil/test-support/assert'

import {
  setActiveEditorStore,
  useActiveEditorStoreRef,
  useEditorStore
} from '@/app/editor/active-store'
import { createEditorStore } from '@/app/editor/session/create'
import { DocumentLibraryCatalog, documentCatalog } from '@/app/libraries/catalog/document'
import { pickedFileLocation, usesLibraryFiles } from '@/app/libraries/places/files'
import { LibraryService } from '@/app/libraries/service'
import * as tauriEnv from '@/app/tauri/env'

import { closeLibraryCaches, isolatedLibraryCache } from '#tests/helpers/libraries/cache'

afterEach(async () => {
  // Stand-ins a test installed are gone though its assertions failed.
  vi.restoreAllMocks()
  await closeLibraryCaches()
})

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

/** Where a document of the Cloud workspace `workspaceId` finds its libraries. */
function workspaceLocation(workspaceId: string) {
  return { kind: 'cloud', origin: 'https://cloud.example.com', workspaceId } as const
}

/**
 * Two documents read through one service, each in a Cloud workspace of its own, whose libraries
 * `firstCatalog` and `secondCatalog` hold.
 */
function twoWorkspaces(firstCatalog: LibraryCatalog, secondCatalog: LibraryCatalog) {
  const service = new LibraryService(undefined, isolatedLibraryCache())
  const firstDocument = createEditorStore()
  const secondDocument = createEditorStore()
  service.places.useWorkspaces((editor) =>
    editor === firstDocument
      ? { catalog: firstCatalog, location: workspaceLocation('first') }
      : { catalog: secondCatalog, location: workspaceLocation('second') }
  )
  return { service, firstDocument, secondDocument }
}

test('a document’s tools read its own workspace’s libraries while the panels follow another', async () => {
  const first = await workspace('first-library')
  const second = await workspace('second-library')
  const { service, firstDocument, secondDocument } = twoWorkspaces(first.catalog, second.catalog)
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
  expect(firstDocument.graph.enabledLibraries.get('first-library')?.location).toEqual(
    workspaceLocation('first')
  )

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
  const workspaces = twoWorkspaces(firstCatalog, new MemoryLibraryCatalog())
  const { service, firstDocument: updated, secondDocument: other } = workspaces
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

test('turns on the library file the person picked, though another file publishes the library', async () => {
  const known = new MemoryLibraryCatalog()
  const picked = new MemoryLibraryCatalog()
  const kit = (name: string) => {
    const graph = new SceneGraph()
    graph.createNode('COMPONENT', graph.getPages()[0].id, { name, componentKey: name })
    return graph
  }
  await known.publishRevision({ libraryId: 'kit', name: 'Kit', graph: kit('known') })
  const chosen = await picked.publishRevision({
    libraryId: 'kit',
    name: 'Kit',
    graph: kit('picked')
  })
  const knownFile = { kind: 'file', path: 'A.fig' } as const
  const pickedFile = { kind: 'file', path: 'B.fig' } as const
  const cache = isolatedLibraryCache()
  const service = new LibraryService(undefined, cache)
  // This computer knows A.fig, which publishes the same library.
  const summary = expectDefined((await known.listLibraries())[0])
  vi.spyOn(service.places, 'discover').mockResolvedValue([{ summary, location: knownFile }])
  // On the desktop, where a document kept on this computer uses library files.
  vi.spyOn(tauriEnv, 'isTauri').mockReturnValue(true)
  vi.spyOn(service.places, 'catalogFor').mockImplementation((_editor, location) =>
    isEqual(location, pickedFile) ? picked : known
  )
  const editor = createEditorStore()

  await service.enableRevision(editor, chosen, () => pickedFile)

  expect(editor.graph.enabledLibraries.get('kit')?.location).toEqual(pickedFile)
  expect(service.enabledAssets.value.map((asset) => asset.asset.key)).toEqual(['picked'])
  vi.restoreAllMocks()

  // Reopened later on this computer, with the picked file not where the document says.
  const reopened = new LibraryService(undefined, cache)
  const gone = () => Promise.reject(new Error('The library file is not where the document says'))
  vi.spyOn(reopened.places, 'discover').mockResolvedValue([])
  vi.spyOn(reopened.places, 'catalogFor').mockReturnValue({
    listLibraries: gone,
    getRevision: gone,
    publishRevision: gone
  })
  await reopened.refresh(editor)
  expect(reopened.enabledAssets.value.map((asset) => asset.asset.key)).toEqual(['picked'])
  editor.dispose()
  vi.restoreAllMocks()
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

test('a listing that ends after the panels moved to another document leaves what they show', async () => {
  const first = await workspace('first-library')
  const second = await workspace('second-library')
  const { service, firstDocument, secondDocument } = twoWorkspaces(first.catalog, second.catalog)
  await service.refresh(firstDocument)
  const answer = createDeferred<undefined>()
  const list = first.catalog.listLibraries.bind(first.catalog)
  first.catalog.listLibraries = async () => {
    await answer.promise
    return list()
  }

  // A publish lists the first document's libraries; the second comes to the front meanwhile.
  const listing = service.listLibraries()
  await service.refresh(secondDocument)
  answer.resolve(undefined)
  await listing

  expect(service.summaries.value.map((library) => library.libraryId)).toEqual(['second-library'])
  firstDocument.dispose()
  secondDocument.dispose()
})

test('turning a library on stays with its document though another tab comes to the front', async () => {
  const first = await workspace('first-library')
  const service = new LibraryService(undefined, isolatedLibraryCache())
  const firstDocument = createEditorStore()
  const secondDocument = createEditorStore()
  service.places.useWorkspaces(() => ({
    catalog: first.catalog,
    location: workspaceLocation('first')
  }))
  const active = useActiveEditorStoreRef()
  const before = active.value
  try {
    setActiveEditorStore(firstDocument)
    await service.refresh(firstDocument)
    // Manage libraries turns it on through the stand-in that follows the tab in front.
    const enabling = service.enable(useEditorStore(), 'first-library')
    setActiveEditorStore(secondDocument)
    await enabling

    expect(firstDocument.graph.enabledLibraries.get('first-library')?.enabled).toBe(true)
    expect(secondDocument.graph.enabledLibraries.size).toBe(0)
  } finally {
    active.value = before
    firstDocument.dispose()
    secondDocument.dispose()
  }
})

test('a library turned on in a document gone to the back leaves the panels on the one shown', async () => {
  const first = await workspace('first-library')
  const second = await workspace('second-library')
  const { service, firstDocument, secondDocument } = twoWorkspaces(first.catalog, second.catalog)
  // Add library file finishes in the first document after the second came to the front.
  await service.refresh(secondDocument)
  await service.enableRevision(firstDocument, first.revision, () => workspaceLocation('first'))

  expect(firstDocument.graph.enabledLibraries.get('first-library')?.enabled).toBe(true)
  expect(service.summaries.value.map((library) => library.libraryId)).toEqual(['second-library'])
  firstDocument.dispose()
  secondDocument.dispose()
})

test('turns no library file on in a document saved to a bucket meanwhile', async () => {
  const known = new MemoryLibraryCatalog()
  const revision = await known.publishRevision({
    libraryId: 'kit',
    name: 'Kit',
    graph: new SceneGraph()
  })
  const service = new LibraryService(undefined, isolatedLibraryCache())
  const editor = createEditorStore()
  // On the desktop, where a document kept on this computer uses library files.
  const desktop = vi.spyOn(tauriEnv, 'isTauri').mockReturnValue(true)
  try {
    expect(usesLibraryFiles(editor)).toBe(true)
    // Add library file was started on this computer, and the document went to a bucket since.
    editor.setStorageDocumentSource(
      { providerId: 's3', containerId: 'team', documentId: 'doc' },
      'Doc'
    )

    await service.enableRevision(editor, revision, () => ({ kind: 'file', path: 'kit.fig' }))

    expect(editor.graph.enabledLibraries.size).toBe(0)
  } finally {
    desktop.mockRestore()
    editor.dispose()
  }
})

test('names a picked library file from where the document is once the library is bound', async () => {
  const known = new MemoryLibraryCatalog()
  const revision = await known.publishRevision({
    libraryId: 'kit',
    name: 'Kit',
    graph: new SceneGraph()
  })
  const cache = isolatedLibraryCache()
  const service = new LibraryService(undefined, cache)
  const editor = createEditorStore()
  let documentPath = '/a/doc.fig'
  editor.getDocumentFilePath = () => documentPath
  const desktop = vi.spyOn(tauriEnv, 'isTauri').mockReturnValue(true)
  // The document is saved to another folder while the picked file is kept.
  const keep = cache.cacheRevision.bind(cache)
  cache.cacheRevision = async (...args) => {
    documentPath = '/b/doc.fig'
    return keep(...args)
  }
  try {
    await service.enableRevision(editor, revision, () =>
      pickedFileLocation(editor, { path: '/a/kit.fig' })
    )

    expect(editor.graph.enabledLibraries.get('kit')?.location).toEqual({
      kind: 'file',
      path: '../a/kit.fig'
    })
  } finally {
    desktop.mockRestore()
    editor.dispose()
  }
})

test('reads a version where the document asking finds it, whichever a tool bound since', async () => {
  const first = await workspace('first-library')
  const second = await workspace('second-library')
  const { service, firstDocument, secondDocument } = twoWorkspaces(first.catalog, second.catalog)
  await service.refresh(firstDocument)
  // A tool working on the second document binds it, and leaves it bound.
  service.bindEditor(secondDocument)

  const revision = await service.getRevision('first-library', undefined, firstDocument)

  expect(revision.manifest.libraryId).toBe('first-library')
  firstDocument.dispose()
  secondDocument.dispose()
})
