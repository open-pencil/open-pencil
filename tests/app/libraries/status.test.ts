import { afterEach, expect, test, vi } from 'bun:test'

import 'fake-indexeddb/auto'
import { effectScope } from 'vue'

import { MemoryLibraryCatalog } from '@open-pencil/core/library'

import { setActiveEditorStore, useActiveEditorStoreRef } from '@/app/editor/active-store'
import { createEditorStore, type EditorStore } from '@/app/editor/session'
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
