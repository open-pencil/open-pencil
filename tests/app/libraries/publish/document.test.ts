import { afterEach, describe, expect, test, vi } from 'bun:test'

import {
  createLibraryRevision,
  keepLibraryPublication,
  readPublishedLibraryRevision,
  readSourceLibraryPublication,
  writeSourceLibraryPublication
} from '@open-pencil/core/library'
import { SceneGraph } from '@open-pencil/scene-graph'
import { createDeferred } from '@open-pencil/std/async'
import { expectDefined } from '@open-pencil/test-support/assert'

import {
  setActiveEditorStore,
  useActiveEditorStoreRef,
  useEditorStore
} from '@/app/editor/active-store'
import { createEditorStore } from '@/app/editor/session'
import type { StorageAdapter } from '@/app/integrations/storage/types'
import * as bucketPlaces from '@/app/libraries/places/bucket'
import {
  discoverPublicationChanges,
  LibraryNotSavedError,
  publishDocumentLibrary
} from '@/app/libraries/publish/document'

import { MemoryObjects } from '#tests/helpers/libraries/objects'

const editors: Array<ReturnType<typeof createEditorStore>> = []

afterEach(() => {
  for (const editor of editors.splice(0)) editor.dispose()
  vi.restoreAllMocks()
})

function libraryDocument() {
  const graph = new SceneGraph()
  graph.createNode('COMPONENT', graph.getPages()[0].id, { name: 'Button', componentKey: 'button' })
  const editor = createEditorStore(graph)
  editors.push(editor)
  return editor
}

const everything = { libraryId: 'kit', name: 'Kit', selectedAssetKeys: new Set(['button']) }

describe('publishing a library file', () => {
  test('offers every asset anew in a file that published before files kept their versions', async () => {
    const editor = libraryDocument()
    writeSourceLibraryPublication(editor.graph, {
      libraryId: 'kit',
      revisionId: 'old',
      name: 'Kit'
    })

    const { publication, changes } = await discoverPublicationChanges(editor, null)
    expect(publication?.libraryId).toBe('kit')
    expect(changes.map((change) => [change.kind, change.asset.key])).toEqual([['added', 'button']])
    const revision = await publishDocumentLibrary(editor, null, everything)
    expect(revision.manifest.previousRevisionId).toBe('old')
  })

  test('goes back to what it published when the file can’t be saved', async () => {
    const editor = libraryDocument()
    const first = await createLibraryRevision({
      libraryId: 'kit',
      name: 'Kit',
      graph: editor.graph
    })
    keepLibraryPublication(editor.graph, first)
    editor.graph.createNode('COMPONENT', editor.graph.getPages()[0].id, {
      name: 'Card',
      componentKey: 'card'
    })
    editor.hasWritableSource = () => true
    editor.saveFigFile = () => Promise.resolve(false)
    const input = { ...everything, selectedAssetKeys: new Set(['card']) }

    await expect(publishDocumentLibrary(editor, null, input)).rejects.toBeInstanceOf(
      LibraryNotSavedError
    )
    expect(readSourceLibraryPublication(editor.graph)?.revisionId).toBe(first.manifest.revisionId)
    expect((await readPublishedLibraryRevision(editor.graph))?.manifest.revisionId).toBe(
      first.manifest.revisionId
    )
    // Publishing again offers the same change.
    const { changes } = await discoverPublicationChanges(editor, null)
    expect(changes.map((change) => change.asset.key)).toEqual(['card'])
  })

  test('keeps what else the document recorded meanwhile when the file can’t be saved', async () => {
    const editor = libraryDocument()
    editor.hasWritableSource = () => true
    editor.saveFigFile = () => {
      // Recorded while the save runs, as a thumbnail set from the open dialog is.
      const root = editor.graph.getNode(editor.graph.rootId)
      const thumbnail = { pluginId: 'open-pencil', key: 'thumbnail', value: 'page' }
      if (root) editor.graph.updateNode(root.id, { pluginData: [...root.pluginData, thumbnail] })
      return Promise.resolve(false)
    }

    await expect(publishDocumentLibrary(editor, null, everything)).rejects.toBeInstanceOf(
      LibraryNotSavedError
    )
    expect(readSourceLibraryPublication(editor.graph)).toBeNull()
    const root = editor.graph.getNode(editor.graph.rootId)
    expect(root?.pluginData.map((entry) => entry.key)).toEqual(['thumbnail'])
  })

  test('notes a saved publication in its bucket once the bucket can be written again', async () => {
    const editor = libraryDocument()
    const objects = new MemoryObjects()
    vi.spyOn(bucketPlaces, 'documentBucket').mockReturnValue({
      endpoint: 'https://s3.example.com',
      bucket: 'team',
      documentId: 'kit-document',
      objects,
      adapter: {} as StorageAdapter
    })
    editor.hasWritableSource = () => true
    editor.saveFigFile = () => {
      // The file is saved, and the bucket goes offline before its note is written.
      objects.fail = true
      return Promise.resolve(true)
    }
    const revision = await publishDocumentLibrary(editor, null, everything).catch(() => null)
    expect(revision).toBeNull()
    objects.fail = false

    // Opening Publish again, with nothing new to publish, writes the note.
    const { changes } = await discoverPublicationChanges(editor, null)
    expect(changes).toEqual([])
    const kept = await readPublishedLibraryRevision(editor.graph)
    const [listed] = await bucketPlaces.bucketLibraries(
      expectDefined(bucketPlaces.documentBucket(editor) ?? undefined)
    )
    expect(listed?.summary.latestRevisionId).toBe(
      expectDefined(kept ?? undefined).manifest.revisionId
    )
    expect(listed?.location).toEqual({
      kind: 'bucket',
      endpoint: 'https://s3.example.com',
      bucket: 'team',
      documentId: 'kit-document'
    })
  })

  test('notes nothing in its bucket from a publication still being saved', async () => {
    const editor = libraryDocument()
    const objects = new MemoryObjects()
    const bucket = {
      endpoint: 'https://s3.example.com',
      bucket: 'team',
      documentId: 'kit-document',
      objects,
      adapter: {} as StorageAdapter
    }
    vi.spyOn(bucketPlaces, 'documentBucket').mockReturnValue(bucket)
    editor.hasWritableSource = () => true
    const started = createDeferred<undefined>()
    const saving = createDeferred<boolean>()
    editor.saveFigFile = () => {
      started.resolve(undefined)
      return saving.promise
    }
    const publishing = publishDocumentLibrary(editor, null, everything)
    await started.promise

    // Publish is opened again while the save waits, which then fails.
    await discoverPublicationChanges(editor, null)
    saving.resolve(false)
    await expect(publishing).rejects.toBeInstanceOf(LibraryNotSavedError)

    expect(await bucketPlaces.bucketLibraries(bucket)).toEqual([])
  })

  test('stays with the document it was started in though another tab comes to the front', async () => {
    const active = useActiveEditorStoreRef()
    const before = active.value
    const first = libraryDocument()
    const second = libraryDocument()
    try {
      setActiveEditorStore(first)
      // Publish is started through the stand-in that follows the tab in front.
      const publishing = publishDocumentLibrary(useEditorStore(), null, everything)
      setActiveEditorStore(second)
      await publishing

      expect(readSourceLibraryPublication(first.graph)?.libraryId).toBe('kit')
      expect(readSourceLibraryPublication(second.graph)).toBeNull()
    } finally {
      active.value = before
    }
  })
})
