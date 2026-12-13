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
import { asDouble } from '@open-pencil/test-support/doubles'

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
import { toast } from '@/app/shell/ui'
import { emitStorageWorkspaceEvent } from '@/app/storage/workspace/events'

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

/** Lets the reads an upload's announcement starts run to their end. */
async function settled(): Promise<void> {
  for (let step = 0; step < 20; step++) await Promise.resolve()
}

/** The bucket the library's document is kept in, reading and writing its small objects. */
function bucketOf(objects: MemoryObjects) {
  return {
    endpoint: 'https://s3.example.com',
    bucket: 'team',
    documentId: 'kit-document',
    objects,
    adapter: asDouble<StorageAdapter>({})
  }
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

  test('notes a publication in its bucket only once the bucket holds its document', async () => {
    const editor = libraryDocument()
    const objects = new MemoryObjects()
    const bucket = bucketOf(objects)
    vi.spyOn(bucketPlaces, 'documentBucket').mockReturnValue(bucket)
    // The save is kept on this device as its second and queued; the upload has not ended yet.
    const save = vi
      .spyOn(bucketPlaces, 'bucketDocumentSave')
      .mockResolvedValue({ revision: 2, uploaded: false })
    editor.hasWritableSource = () => true
    editor.saveFigFile = () => Promise.resolve(true)
    const noted = createDeferred<undefined>()
    const put = objects.putObject.bind(objects)
    objects.putObject = async (...args) => {
      await put(...args)
      noted.resolve(undefined)
    }

    const revision = await publishDocumentLibrary(editor, null, everything)
    // Told of an upload that is not yet the publication's own save, it waits on.
    emitStorageWorkspaceEvent({ providerId: 's3', documentId: 'kit-document', kind: 'synced' })
    await settled()
    expect(await bucketPlaces.bucketLibraries(bucket)).toEqual([])

    save.mockResolvedValue({ revision: 2, uploaded: true })
    emitStorageWorkspaceEvent({ providerId: 's3', documentId: 'kit-document', kind: 'synced' })
    await noted.promise
    const [listed] = await bucketPlaces.bucketLibraries(bucket)
    expect(listed?.summary.latestRevisionId).toBe(revision.manifest.revisionId)
  })

  test('waits no more for an upload once its document is closed', async () => {
    const editor = createEditorStore(libraryDocument().graph)
    const objects = new MemoryObjects()
    vi.spyOn(bucketPlaces, 'documentBucket').mockReturnValue(bucketOf(objects))
    const save = vi
      .spyOn(bucketPlaces, 'bucketDocumentSave')
      .mockResolvedValue({ revision: 2, uploaded: false })
    editor.hasWritableSource = () => true
    editor.saveFigFile = () => Promise.resolve(true)
    await publishDocumentLibrary(editor, null, everything)
    const listening = vi.spyOn(bucketPlaces, 'bucketLibraryOwner')

    editor.dispose()
    save.mockResolvedValue({ revision: 2, uploaded: true })
    emitStorageWorkspaceEvent({ providerId: 's3', documentId: 'kit-document', kind: 'synced' })
    await settled()

    expect(listening).not.toHaveBeenCalled()
    expect(objects.values.size).toBe(0)
  })

  test('says when its bucket can’t be told of a publication, and tells it again on Retry', async () => {
    const editor = libraryDocument()
    const objects = new MemoryObjects()
    const bucket = bucketOf(objects)
    vi.spyOn(bucketPlaces, 'documentBucket').mockReturnValue(bucket)
    vi.spyOn(bucketPlaces, 'bucketDocumentSave').mockResolvedValue({ revision: 1, uploaded: true })
    editor.hasWritableSource = () => true
    // The document is saved and uploaded, and the bucket goes offline before its note is written.
    editor.saveFigFile = () => {
      objects.fail = true
      return Promise.resolve(true)
    }
    const failed = createDeferred<number>()
    const raised = vi.spyOn(toast, 'error').mockImplementation(() => {
      failed.resolve(1)
      return 1
    })
    const revision = await publishDocumentLibrary(editor, null, everything)
    await failed.promise
    const [, retry] = expectDefined(raised.mock.calls[0])
    objects.fail = false

    const noted = createDeferred<undefined>()
    const put = objects.putObject.bind(objects)
    objects.putObject = async (...args) => {
      await put(...args)
      noted.resolve(undefined)
    }
    expectDefined(retry).run(1)
    await noted.promise
    const [listed] = await bucketPlaces.bucketLibraries(bucket)
    expect(listed?.summary.latestRevisionId).toBe(revision.manifest.revisionId)
  })

  test('notes a saved publication in its bucket once the bucket can be written again', async () => {
    const editor = libraryDocument()
    const objects = new MemoryObjects()
    const bucket = bucketOf(objects)
    vi.spyOn(bucketPlaces, 'documentBucket').mockReturnValue(bucket)
    vi.spyOn(bucketPlaces, 'bucketDocumentSave').mockResolvedValue({ revision: 1, uploaded: true })
    editor.hasWritableSource = () => true
    // The document is saved and uploaded, and the bucket goes offline before its note is written.
    editor.saveFigFile = () => {
      objects.fail = true
      return Promise.resolve(true)
    }
    const tried = createDeferred<undefined>()
    const read = objects.getObjectValue.bind(objects)
    objects.getObjectValue = async (key) => {
      if (objects.fail) tried.resolve(undefined)
      return read(key)
    }
    const revision = await publishDocumentLibrary(editor, null, everything)
    await tried.promise
    objects.fail = false

    // Opening Publish again, with nothing new to publish, writes the note.
    const { changes } = await discoverPublicationChanges(editor, null)
    expect(changes).toEqual([])
    const [listed] = await bucketPlaces.bucketLibraries(bucket)
    expect(listed?.summary.latestRevisionId).toBe(revision.manifest.revisionId)
    expect(listed?.location.documentId).toBe('kit-document')
  })

  test('notes nothing in its bucket from a publication still being saved', async () => {
    const editor = libraryDocument()
    const objects = new MemoryObjects()
    const bucket = {
      endpoint: 'https://s3.example.com',
      bucket: 'team',
      documentId: 'kit-document',
      objects,
      adapter: asDouble<StorageAdapter>({})
    }
    vi.spyOn(bucketPlaces, 'documentBucket').mockReturnValue(bucket)
    vi.spyOn(bucketPlaces, 'bucketDocumentSave').mockResolvedValue({ revision: 1, uploaded: true })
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
