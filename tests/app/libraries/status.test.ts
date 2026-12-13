import { afterEach, expect, test, vi } from 'bun:test'

import 'fake-indexeddb/auto'
import { effectScope } from 'vue'

import { MemoryLibraryCatalog } from '@open-pencil/core/library'
import { asDouble } from '@open-pencil/test-support/doubles'

import { setActiveEditorStore, useActiveEditorStoreRef } from '@/app/editor/active-store'
import { createEditorStore, type EditorStore } from '@/app/editor/session'
import * as libraryFiles from '@/app/libraries/places/files'
import { useLibraryService } from '@/app/libraries/service'
import { useDocumentLibraryStatus } from '@/app/libraries/status'
import * as tauriEnv from '@/app/tauri/env'

const active = useActiveEditorStoreRef()
const before = active.value
let scope = effectScope()
let editor: EditorStore | undefined

afterEach(() => {
  scope.stop()
  useLibraryService().places.useCommunity(null)
  active.value = before
  editor?.dispose()
  vi.restoreAllMocks()
})

/** The strip of a document that uses a library it names no place for, so it finds it nowhere. */
async function stripOf(document: EditorStore) {
  document.graph.enabledLibraries.set('kit', { libraryId: 'kit', revisionId: 'r1', enabled: true })
  setActiveEditorStore(document)
  scope = effectScope()
  const status = scope.run(() => useDocumentLibraryStatus())
  await useLibraryService().refresh(document)
  return status
}

test('offers to find a missing library’s file in a document kept on this computer', async () => {
  vi.spyOn(tauriEnv, 'isTauri').mockReturnValue(true)
  editor = createEditorStore()

  const status = await stripOf(editor)

  expect(status?.issues.value.map((issue) => [issue.problem, issue.locatable])).toEqual([
    ['missing', true]
  ])
})

test('offers no file to a document kept in a bucket, which reads none', async () => {
  vi.spyOn(tauriEnv, 'isTauri').mockReturnValue(true)
  editor = createEditorStore()
  editor.setStorageDocumentSource(
    { providerId: 's3', containerId: 'team', documentId: 'doc' },
    'Screens'
  )

  const status = await stripOf(editor)

  expect(status?.issues.value.map((issue) => [issue.problem, issue.locatable])).toEqual([
    ['missing', false]
  ])
})

test('says a gallery library the document names is gone, not that it names no place', async () => {
  editor = createEditorStore()
  editor.graph.enabledLibraries.set('kit', {
    libraryId: 'kit',
    revisionId: 'r1',
    enabled: true,
    location: { kind: 'community' }
  })
  // The gallery no longer publishes it.
  useLibraryService().places.useCommunity(new MemoryLibraryCatalog())
  setActiveEditorStore(editor)
  scope = effectScope()
  const status = scope.run(() => useDocumentLibraryStatus())
  await useLibraryService().refresh(editor)

  expect(status?.issues.value.map((issue) => [issue.problem, issue.placed])).toEqual([
    ['missing', true]
  ])
})

test('places no file a person located once the document went to a bucket meanwhile', async () => {
  vi.spyOn(tauriEnv, 'isTauri').mockReturnValue(true)
  editor = createEditorStore()
  const placed = { kind: 'file', path: 'kit.fig' } as const
  editor.graph.enabledLibraries.set('kit', {
    libraryId: 'kit',
    revisionId: 'r1',
    enabled: true,
    location: placed
  })
  const document = editor
  vi.spyOn(libraryFiles, 'pickLibraryFile').mockResolvedValue({ path: '/elsewhere/kit.fig' })
  vi.spyOn(libraryFiles, 'pickedFileCatalog').mockReturnValue(
    asDouble<ReturnType<typeof libraryFiles.pickedFileCatalog>>({
      listLibraries: async () => [
        { libraryId: 'kit', name: 'Kit', latestRevisionId: 'r1', publishedAt: '', assetCount: 1 }
      ]
    })
  )
  // While the picked file is kept, the document is saved to a bucket.
  vi.spyOn(libraryFiles, 'keepPickedFile').mockImplementation(async () => {
    document.setStorageDocumentSource(
      { providerId: 's3', containerId: 'team', documentId: 'doc' },
      'Doc'
    )
  })
  setActiveEditorStore(editor)
  scope = effectScope()
  const status = scope.run(() => useDocumentLibraryStatus())

  await status?.locate('kit')

  expect(editor.graph.enabledLibraries.get('kit')?.location).toEqual(placed)
})
