import { afterEach, describe, expect, test, vi } from 'bun:test'

import { exportFigFile, parseFigFile } from '@open-pencil/core/io/formats/fig'
import {
  createLibraryRevision,
  keepLibraryPublication,
  MemoryLibraryCatalog,
  readPublishedLibraryRevision,
  readSourceLibraryPublication,
  writeSourceLibraryPublication
} from '@open-pencil/core/library'
import { initCodec } from '@open-pencil/kiwi/fig/codec'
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
import * as libraryFiles from '@/app/libraries/places/files'
import { noteKeptPublicationOnceUploaded } from '@/app/libraries/publish/bucket'
import {
  discoverPublicationChanges,
  LibraryNotSavedError,
  LibraryPublishedNotSavedError,
  newPublicationChanges,
  publishDocumentLibrary
} from '@/app/libraries/publish/document'
import { toast } from '@/app/shell/ui'
import { emitStorageWorkspaceEvent } from '@/app/storage/workspace/events'

import { settle } from '#tests/helpers/async'
import { bucketDocument, MemoryObjects } from '#tests/helpers/libraries/objects'
import { clearToasts } from '#tests/helpers/toasts'

const editors: Array<ReturnType<typeof createEditorStore>> = []

afterEach(() => {
  for (const editor of editors.splice(0)) editor.dispose()
  // A test that says something leaves it in the app's toast list.
  for (const entry of toast.toasts.value) toast.remove(entry.id)
  vi.restoreAllMocks()
  clearToasts()
})

function libraryDocument() {
  const graph = new SceneGraph()
  graph.createNode('COMPONENT', graph.getPages()[0].id, { name: 'Button', componentKey: 'button' })
  const editor = createEditorStore(graph)
  editors.push(editor)
  return editor
}

const everything = { libraryId: 'kit', name: 'Kit', selectedAssetKeys: new Set(['button']) }

/** Opens `graph` from a file as the app does, with only its first page loaded. */
async function reopened(graph: SceneGraph) {
  await initCodec()
  const bytes = await exportFigFile(graph)
  const editor = createEditorStore(
    await parseFigFile(bytes.slice().buffer, { populate: 'first-page' })
  )
  editors.push(editor)
  const second = expectDefined(editor.graph.getPages()[1], 'the second page')
  expect(editor.isPagePending(second.id)).toBe(true)
  return editor
}

/** A library with a button on its first page and a card on its second. */
function twoPageLibrary() {
  const editor = libraryDocument()
  const second = editor.graph.addPage('Cards')
  editor.graph.createNode('COMPONENT', second.id, { name: 'Card', componentKey: 'card' })
  return editor
}

describe('publishing a library with pages not opened yet', () => {
  const both = { ...everything, selectedAssetKeys: new Set(['button', 'card']) }

  test('keeps the components on them when another page changed', async () => {
    const source = twoPageLibrary()
    await publishDocumentLibrary(source, null, both)
    const editor = await reopened(source.graph)
    const page = editor.graph.getPages()[0]
    const button = expectDefined(editor.graph.getChildren(page.id)[0], 'the published component')
    editor.graph.updateNode(button.id, { width: button.width + 10 })

    const { changes } = await discoverPublicationChanges(editor, null)
    expect(changes.map((change) => [change.kind, change.asset.key])).toEqual([
      ['modified', 'button']
    ])
    expect(editor.state.currentPageId).toBe(page.id)
  })

  test('publishes the components on them though nothing listed the changes first', async () => {
    const source = twoPageLibrary()
    await publishDocumentLibrary(source, null, both)
    const editor = await reopened(source.graph)
    const [button] = editor.graph.getChildren(editor.graph.getPages()[0].id)
    editor.graph.updateNode(button.id, { width: button.width + 10 })

    const revision = await publishDocumentLibrary(editor, null, both)
    expect(revision.manifest.assets.map((asset) => asset.key).toSorted()).toEqual([
      'button',
      'card'
    ])
  })

  test('offers the components on them in a first publication', async () => {
    const editor = await reopened(twoPageLibrary().graph)
    const changes = await newPublicationChanges(editor)
    expect(changes.map((change) => change.asset.key).toSorted()).toEqual(['button', 'card'])
  })

  test('publishes nothing when one of them can’t be loaded', async () => {
    const source = twoPageLibrary()
    await publishDocumentLibrary(source, null, both)
    const editor = await reopened(source.graph)
    vi.spyOn(editor, 'preparePageNodes').mockImplementation((pageId) =>
      Promise.resolve(pageId === editor.state.currentPageId)
    )
    const before = readSourceLibraryPublication(editor.graph)

    await expect(publishDocumentLibrary(editor, null, both)).rejects.toThrow('Cards')
    expect(readSourceLibraryPublication(editor.graph)).toEqual(before)
  })

  test('names the page whose loading failed, keeping why', async () => {
    const source = twoPageLibrary()
    await publishDocumentLibrary(source, null, both)
    const editor = await reopened(source.graph)
    const reason = new Error('Failed to fetch')
    vi.spyOn(editor, 'preparePageNodes').mockImplementation((pageId) =>
      pageId === editor.state.currentPageId ? Promise.resolve(true) : Promise.reject(reason)
    )
    const before = readSourceLibraryPublication(editor.graph)

    await expect(publishDocumentLibrary(editor, null, both)).rejects.toMatchObject({
      message: 'Page “Cards” could not be loaded',
      cause: reason
    })
    expect(readSourceLibraryPublication(editor.graph)).toEqual(before)
  })
})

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
    const bucket = bucketDocument(objects, 'kit-document')
    vi.spyOn(bucketPlaces, 'documentBucket').mockReturnValue(bucket)
    // The save is kept on this device as its second and queued; the upload has not ended yet.
    const save = vi
      .spyOn(bucketPlaces, 'bucketDocumentSave')
      .mockResolvedValue({ revision: 2, uploaded: false })
    editor.hasWritableSource = () => true
    editor.saveFigFile = () => Promise.resolve(true)
    const noted = objects.written()

    const revision = await publishDocumentLibrary(editor, null, everything)
    // Told of an upload that is not yet the publication's own save, it waits on.
    emitStorageWorkspaceEvent({ providerId: 's3', documentId: 'kit-document', kind: 'synced' })
    await settle()
    expect(await bucketPlaces.bucketLibraries(bucket)).toEqual([])

    save.mockResolvedValue({ revision: 2, uploaded: true })
    emitStorageWorkspaceEvent({ providerId: 's3', documentId: 'kit-document', kind: 'synced' })
    await noted
    const [listed] = await bucketPlaces.bucketLibraries(bucket)
    expect(listed?.summary.latestRevisionId).toBe(revision.manifest.revisionId)
  })

  test('waits no more for an upload once its document is closed', async () => {
    const editor = createEditorStore(libraryDocument().graph)
    const objects = new MemoryObjects()
    vi.spyOn(bucketPlaces, 'documentBucket').mockReturnValue(
      bucketDocument(objects, 'kit-document')
    )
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
    await settle()

    expect(listening).not.toHaveBeenCalled()
    expect(objects.values.size).toBe(0)
  })

  test('says when its bucket can’t be told of a publication, and tells it again on Retry', async () => {
    const editor = libraryDocument()
    const objects = new MemoryObjects()
    const bucket = bucketDocument(objects, 'kit-document')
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

    const noted = objects.written()
    expectDefined(retry).run(1)
    await noted
    const [listed] = await bucketPlaces.bucketLibraries(bucket)
    expect(listed?.summary.latestRevisionId).toBe(revision.manifest.revisionId)
  })

  test('notes a saved publication in its bucket once the bucket can be written again', async () => {
    const editor = libraryDocument()
    const objects = new MemoryObjects()
    const bucket = bucketDocument(objects, 'kit-document')
    vi.spyOn(bucketPlaces, 'documentBucket').mockReturnValue(bucket)
    vi.spyOn(bucketPlaces, 'bucketDocumentSave').mockResolvedValue({ revision: 1, uploaded: true })
    editor.hasWritableSource = () => true
    // The document is saved and uploaded, and the bucket goes offline before its note is written.
    editor.saveFigFile = () => {
      objects.fail = true
      return Promise.resolve(true)
    }
    // The note that fails says so, here in no shared toast a later test would see.
    const failed = createDeferred<number>()
    vi.spyOn(toast, 'error').mockImplementation(() => {
      failed.resolve(1)
      return 1
    })
    const revision = await publishDocumentLibrary(editor, null, everything)
    await failed.promise
    objects.fail = false

    // Opening Publish again, with nothing new to publish, writes the note.
    const noted = objects.written()
    const { changes } = await discoverPublicationChanges(editor, null)
    expect(changes).toEqual([])
    await noted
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

  test('notes a library published before its document was saved, once saved to a bucket', async () => {
    const editor = libraryDocument()
    // Published while the document was saved nowhere, so it only keeps the version.
    const revision = await publishDocumentLibrary(editor, null, everything)
    const objects = new MemoryObjects()
    const bucket = bucketDocument(objects, 'kit-document')
    vi.spyOn(bucketPlaces, 'documentBucket').mockReturnValue(bucket)
    vi.spyOn(bucketPlaces, 'bucketDocumentSave').mockResolvedValue({ revision: 1, uploaded: true })
    const noted = objects.written()

    await noteKeptPublicationOnceUploaded(editor)
    await noted

    const [listed] = await bucketPlaces.bucketLibraries(bucket)
    expect(listed?.summary.latestRevisionId).toBe(revision.manifest.revisionId)
  })

  test('never lets an earlier publication’s note land after a later one’s', async () => {
    const editor = libraryDocument()
    const objects = new MemoryObjects()
    const bucket = bucketDocument(objects, 'kit-document')
    vi.spyOn(bucketPlaces, 'documentBucket').mockReturnValue(bucket)
    vi.spyOn(bucketPlaces, 'bucketDocumentSave').mockResolvedValue({ revision: 1, uploaded: true })
    editor.hasWritableSource = () => true
    editor.saveFigFile = () => Promise.resolve(true)
    // The first note stops before reading the bucket, until the second publication is made.
    const gate = createDeferred<undefined>()
    const read = objects.getObjectValue.bind(objects)
    let reads = 0
    objects.getObjectValue = async (key) => {
      if (++reads === 2) await gate.promise
      return read(key)
    }
    await publishDocumentLibrary(editor, null, everything)
    await settle()
    editor.graph.createNode('COMPONENT', editor.graph.getPages()[0].id, {
      name: 'Card',
      componentKey: 'card'
    })
    const later = await publishDocumentLibrary(editor, null, {
      ...everything,
      selectedAssetKeys: new Set(['card'])
    })
    await settle()
    gate.resolve(undefined)
    await settle()
    await settle()

    const [listed] = await bucketPlaces.bucketLibraries(bucket)
    expect(listed?.summary.latestRevisionId).toBe(later.manifest.revisionId)
  })

  test('says when reopening Publish can’t repair its bucket note', async () => {
    const editor = libraryDocument()
    const objects = new MemoryObjects()
    vi.spyOn(bucketPlaces, 'documentBucket').mockReturnValue(
      bucketDocument(objects, 'kit-document')
    )
    vi.spyOn(bucketPlaces, 'bucketDocumentSave').mockResolvedValue({ revision: 1, uploaded: true })
    // Published while the document was saved nowhere, so its bucket has no note of it yet.
    await publishDocumentLibrary(editor, null, everything)
    objects.putObject = () => Promise.reject(new Error('The bucket refuses writes'))
    const said = createDeferred<string>()
    vi.spyOn(toast, 'error').mockImplementation((message) => {
      said.resolve(message)
      return 1
    })

    await discoverPublicationChanges(editor, null)

    expect(await said.promise).toContain('Kit')
  })

  test('notes the version a failed Publish went back to, which waited behind it', async () => {
    const editor = libraryDocument()
    const objects = new MemoryObjects()
    const bucket = bucketDocument(objects, 'kit-document')
    vi.spyOn(bucketPlaces, 'documentBucket').mockReturnValue(bucket)
    // The first publication's save is queued; its upload has not ended yet.
    const save = vi
      .spyOn(bucketPlaces, 'bucketDocumentSave')
      .mockResolvedValue({ revision: 1, uploaded: false })
    editor.hasWritableSource = () => true
    editor.saveFigFile = () => Promise.resolve(true)
    const first = await publishDocumentLibrary(editor, null, everything)
    // A second publication waits on its save while the first one's upload ends.
    editor.graph.createNode('COMPONENT', editor.graph.getPages()[0].id, {
      name: 'Card',
      componentKey: 'card'
    })
    const saving = createDeferred<boolean>()
    const started = createDeferred<undefined>()
    editor.saveFigFile = () => {
      started.resolve(undefined)
      return saving.promise
    }
    const second = publishDocumentLibrary(editor, null, {
      ...everything,
      selectedAssetKeys: new Set(['card'])
    })
    await started.promise
    save.mockResolvedValue({ revision: 1, uploaded: true })
    emitStorageWorkspaceEvent({ providerId: 's3', documentId: 'kit-document', kind: 'synced' })
    await settle()
    expect(await bucketPlaces.bucketLibraries(bucket)).toEqual([])

    // The second save fails, and the document goes back to the first publication.
    const noted = objects.written()
    saving.resolve(false)
    await expect(second).rejects.toBeInstanceOf(LibraryNotSavedError)
    await noted
    const [listed] = await bucketPlaces.bucketLibraries(bucket)
    expect(listed?.summary.latestRevisionId).toBe(first.manifest.revisionId)
  })

  test('says when another document of its bucket took a new library’s ID first', async () => {
    const editor = libraryDocument()
    const objects = new MemoryObjects()
    vi.spyOn(bucketPlaces, 'documentBucket').mockReturnValue(
      bucketDocument(objects, 'kit-document')
    )
    const save = vi
      .spyOn(bucketPlaces, 'bucketDocumentSave')
      .mockResolvedValue({ revision: 1, uploaded: false })
    editor.hasWritableSource = () => true
    editor.saveFigFile = () => Promise.resolve(true)
    await publishDocumentLibrary(editor, null, everything)
    // Another document of the bucket publishes the same new ID before this one's upload ends.
    const theirs = await createLibraryRevision({
      libraryId: 'kit',
      name: 'Kit',
      graph: new SceneGraph()
    })
    await bucketPlaces.noteBucketLibrary(bucketDocument(objects, 'other-document'), theirs)
    const said = createDeferred<string>()
    vi.spyOn(toast, 'error').mockImplementation((message) => {
      said.resolve(message)
      return 1
    })

    save.mockResolvedValue({ revision: 1, uploaded: true })
    emitStorageWorkspaceEvent({ providerId: 's3', documentId: 'kit-document', kind: 'synced' })

    expect(await said.promise).toContain('kit')
  })

  test('keeps a version its workspace took though the file can’t be saved, and says so', async () => {
    const editor = libraryDocument()
    const workspace = new MemoryLibraryCatalog()
    editor.hasWritableSource = () => true
    editor.saveFigFile = () => Promise.resolve(false)

    const failure = await publishDocumentLibrary(editor, workspace, everything).catch(
      (error: unknown) => error
    )

    expect(failure).toBeInstanceOf(LibraryPublishedNotSavedError)
    const [listed] = await workspace.listLibraries()
    expect(readSourceLibraryPublication(editor.graph)?.revisionId).toBe(listed?.latestRevisionId)
  })

  test('says when Browse can’t offer the published file under its name', async () => {
    const editor = libraryDocument()
    editor.hasWritableSource = () => true
    editor.saveFigFile = () => Promise.resolve(true)
    vi.spyOn(libraryFiles, 'documentLibraryFile').mockReturnValue({
      handle: asDouble<FileSystemFileHandle>({ kind: 'file', name: 'kit.fig' })
    })
    vi.spyOn(libraryFiles, 'keepPickedFile').mockRejectedValue(
      new libraryFiles.LibraryFileNameTakenError('kit.fig')
    )
    const said = vi.spyOn(toast, 'error').mockReturnValue(1)

    await publishDocumentLibrary(editor, null, everything)

    expect(said.mock.calls.map(([message]) => message).join('\n')).toContain('kit.fig')
  })
})
