import { afterEach, expect, test, vi } from 'bun:test'

import 'fake-indexeddb/auto'

import type { CloudLibrary } from '@open-pencil/cloud/contract'
import {
  bindLibraryRevision,
  createLibraryRevision,
  materializeLibraryAsset
} from '@open-pencil/core/library'
import { SceneGraph } from '@open-pencil/scene-graph'
import { createDeferred } from '@open-pencil/std/async'
import { asDouble } from '@open-pencil/test-support/doubles'

import { setActiveEditorStore, useActiveEditorStoreRef } from '@/app/editor/active-store'
import { createEditorStore, type EditorStore } from '@/app/editor/session'
import * as storageRuntime from '@/app/integrations/storage/runtime'
import type { StorageAdapter } from '@/app/integrations/storage/types'
import { CloudLibraryCatalog, type CloudLibraryCatalogTarget } from '@/app/libraries/catalog/cloud'
import {
  instanceCommunityLibrary,
  openLibraryMainComponent,
  watchLibraryMainComponents
} from '@/app/libraries/main-component'
import { useLibraryService } from '@/app/libraries/service'
import { toast } from '@/app/shell/ui'
import * as storageTabs from '@/app/tabs/open/storage'

import { settle } from '#tests/helpers/async'

const WORKSPACE = { kind: 'cloud', origin: 'https://cloud.example.com', workspaceId: 'ws' } as const
const CLOUD_DOCUMENT = { providerId: 'cloud', containerId: 'ws', documentId: 'screens' }

const editors: EditorStore[] = []

afterEach(() => {
  for (const editor of editors.splice(0)) editor.dispose()
  vi.restoreAllMocks()
  useLibraryService().places.useWorkspaces(() => null)
})

/** A Cloud document using a workspace library, whose workspace lists the library's document. */
async function workspaceInstance() {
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
  const documentOf = vi.fn((libraryId: string) => catalog.documentOf(libraryId))
  useLibraryService().places.useWorkspaces(() => ({ catalog, location: WORKSPACE, documentOf }))
  vi.spyOn(storageRuntime, 'createStorageAdapter').mockReturnValue(asDouble<StorageAdapter>({}))
  return { editor, componentId, library, documentOf }
}

test('says why it can’t open a library’s document, not a click that does nothing', async () => {
  const { editor, componentId } = await workspaceInstance()
  const instance = editor.graph.createInstance(componentId, editor.graph.getPages()[0].id)
  if (!instance) throw new Error('Expected the instance')
  vi.spyOn(storageTabs, 'openStorageDocumentInNewTab').mockRejectedValue(
    new Error('The document is in Trash')
  )
  const said = createDeferred<string>()
  vi.spyOn(toast, 'error').mockImplementation((message) => {
    said.resolve(message)
    return 1
  })
  const active = useActiveEditorStoreRef()
  const before = active.value
  setActiveEditorStore(editor)
  const stop = watchLibraryMainComponents()
  try {
    editor.select([instance.id])
    await editor.goToMainComponent()
    expect(await said.promise).toContain('The document is in Trash')
  } finally {
    stop()
    active.value = before
  }
})

test('goes to a workspace library’s main component in the document that publishes it', async () => {
  const { editor, componentId, library } = await workspaceInstance()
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

test('hears no request to go to a main component once the watch is stopped', async () => {
  const { editor, componentId } = await workspaceInstance()
  const instance = editor.graph.createInstance(componentId, editor.graph.getPages()[0].id)
  if (!instance) throw new Error('Expected the instance')
  const opened = vi.spyOn(storageTabs, 'openStorageDocumentInNewTab')
  const active = useActiveEditorStoreRef()
  const before = active.value
  setActiveEditorStore(editor)
  try {
    watchLibraryMainComponents()()
    editor.select([instance.id])
    await editor.goToMainComponent()
    await settle()
    expect(opened).not.toHaveBeenCalled()
  } finally {
    active.value = before
  }
})

test('opens a workspace library from the workspace the request began in', async () => {
  const { editor, componentId, library, documentOf } = await workspaceInstance()
  // The document is saved to another workspace while the library's document is looked up.
  documentOf.mockImplementation(async () => {
    editor.setStorageDocumentSource(
      { providerId: 'cloud', containerId: 'other', documentId: 'screens' },
      'Screens'
    )
    return 'kit-document'
  })
  const opened = vi
    .spyOn(storageTabs, 'openStorageDocumentInNewTab')
    .mockImplementation(async () => {
      const opened = createEditorStore(library)
      editors.push(opened)
      return opened
    })

  await openLibraryMainComponent(editor, componentId)

  expect(opened.mock.calls.map(([, location]) => location)).toEqual([
    { providerId: 'cloud', containerId: 'ws' }
  ])
})
