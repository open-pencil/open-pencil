import { afterEach, expect, test, vi } from 'bun:test'

import 'fake-indexeddb/auto'

import type { CloudLibrary } from '@open-pencil/cloud/contract'
import {
  bindLibraryRevision,
  createLibraryRevision,
  materializeLibraryAsset
} from '@open-pencil/core/library'
import { SceneGraph } from '@open-pencil/scene-graph'
import { asDouble } from '@open-pencil/test-support/doubles'

import { createEditorStore, type EditorStore } from '@/app/editor/session'
import * as storageRuntime from '@/app/integrations/storage/runtime'
import type { StorageAdapter } from '@/app/integrations/storage/types'
import { CloudLibraryCatalog, type CloudLibraryCatalogTarget } from '@/app/libraries/catalog/cloud'
import { instanceCommunityLibrary, openLibraryMainComponent } from '@/app/libraries/main-component'
import { useLibraryService } from '@/app/libraries/service'
import * as storageTabs from '@/app/tabs/open/storage'

const WORKSPACE = { kind: 'cloud', origin: 'https://cloud.example.com', workspaceId: 'ws' } as const
const CLOUD_DOCUMENT = { providerId: 'cloud', containerId: 'ws', documentId: 'screens' }

const editors: EditorStore[] = []

afterEach(() => {
  for (const editor of editors.splice(0)) editor.dispose()
  vi.restoreAllMocks()
  useLibraryService().places.useWorkspaces(() => null)
})

test('goes to a workspace library’s main component in the document that publishes it', async () => {
  const library = new SceneGraph()
  library.createNode('COMPONENT', library.getPages()[0].id, {
    name: 'Button',
    componentKey: 'button'
  })
  const revision = await createLibraryRevision({ libraryId: 'kit', name: 'Kit', graph: library })
  const editor = createEditorStore()
  editors.push(editor)
  editor.setStorageDocumentSource(CLOUD_DOCUMENT, 'Screens')
  const { componentId } = materializeLibraryAsset(editor.graph, revision, 'button')
  bindLibraryRevision(editor.graph, revision, WORKSPACE)
  // The workspace lists the document each of its libraries is published from.
  const client = asDouble<CloudLibraryCatalogTarget['client']>({
    listWorkspaceLibraries: async () => [
      asDouble<CloudLibrary>({ libraryId: 'kit', documentId: 'kit-document' })
    ]
  })
  const catalog = new CloudLibraryCatalog({
    client,
    workspaceId: 'ws',
    objectFetch: fetch,
    publisher: null
  })
  useLibraryService().places.useWorkspaces(() => ({
    catalog,
    location: WORKSPACE,
    documentOf: (libraryId) => catalog.documentOf(libraryId)
  }))
  vi.spyOn(storageRuntime, 'createStorageAdapter').mockReturnValue(asDouble<StorageAdapter>({}))
  const opened = vi
    .spyOn(storageTabs, 'openStorageDocumentInNewTab')
    .mockImplementation(async () => {
      const opened = createEditorStore(library)
      editors.push(opened)
      return opened
    })

  await openLibraryMainComponent(editor, componentId)

  expect(opened.mock.calls.map(([document, location]) => [document.id, location])).toEqual([
    ['kit-document', { providerId: 'cloud', containerId: 'ws' }]
  ])
})

test('offers to view a community library from its instance, and no other', async () => {
  const library = new SceneGraph()
  library.createNode('COMPONENT', library.getPages()[0].id, {
    name: 'Button',
    componentKey: 'button'
  })
  const revision = await createLibraryRevision({ libraryId: 'kit', name: 'Kit', graph: library })
  const editor = createEditorStore()
  editors.push(editor)
  const { componentId } = materializeLibraryAsset(editor.graph, revision, 'button')
  const instance = editor.graph.createInstance(componentId, editor.graph.getPages()[0].id)
  if (!instance) throw new Error('Expected the instance')

  bindLibraryRevision(editor.graph, revision, { kind: 'community' })
  expect(instanceCommunityLibrary(editor, instance.id)).toBe('kit')
  bindLibraryRevision(editor.graph, revision, WORKSPACE)
  expect(instanceCommunityLibrary(editor, instance.id)).toBeNull()
})
