import { onScopeDispose } from 'vue'

import {
  createLibraryRevision,
  createSelectiveLibraryRevision,
  discoverPublishableLibraryChanges,
  ensureLibraryAssetKeys,
  keepLibraryPublication,
  librarySummary,
  publishableLibraryAssets,
  readPublishedLibraryRevision,
  readSourceLibraryPublication,
  writeSourceLibraryPublication,
  type ComponentLibraryRevision,
  type LibraryAssetChange,
  type LibraryCatalog,
  type LibraryThumbnailRenderer,
  type PublishLibraryInput
} from '@open-pencil/core/library'
import type { PluginDataEntry, SourceLibraryPublication } from '@open-pencil/scene-graph'
import {
  isPluginDataEntry,
  OPEN_PENCIL_PLUGIN_DATA,
  type PluginDataKey
} from '@open-pencil/scene-graph/plugin-data'
import { messageStores } from '@open-pencil/vue/i18n'

import { ownEditorStore } from '@/app/editor/active-store'
import type { EditorStore } from '@/app/editor/session'
import type { LibraryPublicationState } from '@/app/libraries/catalog/cloud'
import {
  bucketDocumentUploaded,
  bucketLibraryOwner,
  documentBucket,
  noteBucketLibrary,
  onceBucketDocumentUploaded,
  type DocumentBucket
} from '@/app/libraries/places/bucket'
import { documentLibraryFile, keepPickedFile } from '@/app/libraries/places/files'
import { toast } from '@/app/shell/ui'

/** The library's own file could not be saved, so nothing was published; the save says why. */
export class LibraryNotSavedError extends Error {
  constructor() {
    super('The library file could not be saved')
    this.name = 'LibraryNotSavedError'
  }
}

/**
 * Where a document's publication goes besides the document itself: its Cloud workspace, which
 * lists it to the workspace, or the one catalog a test supplies; none for a file or a bucket
 * document, which is the library itself.
 */
export type PublicationTarget = LibraryCatalog & {
  publicationState?(libraryId: string): Promise<LibraryPublicationState>
}

export interface PublishSelectedInput {
  libraryId: string
  name: string
  description?: string
  selectedAssetKeys: ReadonlySet<string>
  renderThumbnail?: LibraryThumbnailRenderer
}

/**
 * The library the document is published as, brought up to date with a target that keeps one
 * library per document, as a Cloud workspace does: a newer revision there is the document's own,
 * from a publish whose answer was lost, so it becomes the one the next publish follows. Null when
 * the library's ID belongs to another document, as it does for a copy of the library's file,
 * which then publishes as a library of its own.
 */
export async function reconcilePublication(
  asked: EditorStore,
  target: PublicationTarget | null
): Promise<SourceLibraryPublication | null> {
  const editor = ownEditorStore(asked)
  const publication = readSourceLibraryPublication(editor.graph)
  if (!publication) return null
  if (await takenInBucket(editor, publication.libraryId, publication)) return null
  const state = await target?.publicationState?.(publication.libraryId)
  if (!state) return publication
  if (state.owner === 'other') return null
  if (state.owner === 'none' || !state.revisionId || state.revisionId === publication.revisionId)
    return publication
  const current = { ...publication, revisionId: state.revisionId }
  writeSourceLibraryPublication(editor.graph, current)
  return current
}

/**
 * The documents whose publication is being saved: until the save ends, the version a document
 * keeps may still go back, so no note is written from it.
 */
const savingPublication = new WeakSet<EditorStore>()

/**
 * Whether another document of the bucket `editor`'s document is kept in publishes `libraryId`;
 * false outside a bucket, or while the bucket can't be read, whose note then refuses it on publish.
 * Given the document's own `publication`, a note that names an older version, as after a publish
 * whose file was saved but whose note could not be written, is written again from the version the
 * document keeps.
 */
async function takenInBucket(
  editor: EditorStore,
  libraryId: string,
  publication?: SourceLibraryPublication
): Promise<boolean> {
  const bucket = documentBucket(editor)
  if (!bucket) return false
  const owner = await bucketLibraryOwner(bucket, libraryId).catch(() => null)
  if (owner?.documentId && owner.documentId !== bucket.documentId) return true
  if (!owner || !publication || owner.revisionId === publication.revisionId) return false
  // Only once the save has ended and the bucket holds it, so the note names what it holds.
  if (savingPublication.has(editor)) return false
  if (await bucketDocumentUploaded(bucket).catch(() => false)) {
    await noteKeptPublication(editor, bucket, publication)
  }
  return false
}

/**
 * Notes `revision` in the bucket once the bucket holds the document that publishes it, while the
 * document still publishes it: a note never names a version the bucket's document does not hold,
 * and an upload that fails leaves the note as it was, for the next Publish to bring up to date.
 */
function noteOnceUploaded(
  editor: EditorStore,
  bucket: DocumentBucket,
  revision: ComponentLibraryRevision
): void {
  const note = () => {
    const current = readSourceLibraryPublication(editor.graph)
    if (current?.revisionId !== revision.manifest.revisionId) return
    noteBucketLibrary(bucket, revision).catch((error: unknown) => {
      console.warn('[Libraries] Could not note the library in its bucket', error)
      const messages = messageStores['panels/libraries'].get()
      toast.error(messages.libraryNotNoted({ name: revision.manifest.name }), {
        label: messages.retryLibrary,
        run: (toastId) => {
          toast.remove(toastId)
          note()
        }
      })
    })
  }
  const stopWaiting = onceBucketDocumentUploaded(bucket, note)
  // A closed document waits no more, and keeps neither itself nor the revision alive.
  const registered = editor.runInScope(() => {
    onScopeDispose(stopWaiting)
    return true
  })
  if (!registered) stopWaiting()
}

/** Notes in the bucket the version the document keeps, where it is `publication`'s. */
async function noteKeptPublication(
  editor: EditorStore,
  bucket: DocumentBucket,
  publication: SourceLibraryPublication
): Promise<void> {
  try {
    const kept = await readPublishedLibraryRevision(editor.graph)
    if (kept?.manifest.revisionId === publication.revisionId) await noteBucketLibrary(bucket, kept)
  } catch (error) {
    // Written on the next try; the document's own file is the library meanwhile.
    console.warn('[Libraries] Could not note the library in its bucket', error)
  }
}

/**
 * The version the document last published: the one it keeps itself, or, for a document that
 * published before documents kept it, the target's. Null for such a document with no target, as a
 * library file is, which then publishes its assets anew under the same ID.
 */
async function previousPublished(
  editor: EditorStore,
  target: PublicationTarget | null,
  publication: SourceLibraryPublication
): Promise<ComponentLibraryRevision | null> {
  const kept = await readPublishedLibraryRevision(editor.graph)
  if (kept?.manifest.revisionId === publication.revisionId) return kept
  return target ? target.getRevision(publication.libraryId, publication.revisionId) : null
}

/** Every asset the document can publish, as a first publication offers them. */
export function newPublicationChanges(editor: EditorStore): LibraryAssetChange[] {
  ensureLibraryAssetKeys(editor.graph)
  return publishableLibraryAssets(editor.graph).map((asset) => ({
    kind: 'added' as const,
    asset: { ...asset, contentHash: '' }
  }))
}

export async function discoverPublicationChanges(
  asked: EditorStore,
  target: PublicationTarget | null
): Promise<{ publication: SourceLibraryPublication | null; changes: LibraryAssetChange[] }> {
  const editor = ownEditorStore(asked)
  const publication = await reconcilePublication(editor, target)
  if (!publication) return { publication: null, changes: [] }
  const previous = await previousPublished(editor, target, publication)
  if (!previous) return { publication, changes: newPublicationChanges(editor) }
  const { changes } = await discoverPublishableLibraryChanges(previous, editor.graph)
  return { publication, changes }
}

/** The publication `input` makes of the document, on the version it published before or anew. */
async function publicationInput(
  editor: EditorStore,
  target: PublicationTarget | null,
  input: PublishSelectedInput
): Promise<PublishLibraryInput> {
  if (await takenInBucket(editor, input.libraryId)) {
    throw new Error(`Another document in this bucket publishes ${input.libraryId}`)
  }
  const reconciled = await reconcilePublication(editor, target)
  // Published under another ID, as a copy of a library's file is, the document starts a library.
  const publication = reconciled?.libraryId === input.libraryId ? reconciled : null
  const previous = publication && (await previousPublished(editor, target, publication))
  if (!publication || !previous) {
    const assetIds = publishableLibraryAssets(editor.graph)
      .filter((asset) => input.selectedAssetKeys.has(asset.key))
      .map((asset) => asset.sourceId)
    ensureLibraryAssetKeys(editor.graph, assetIds)
    return {
      libraryId: input.libraryId,
      name: input.name,
      graph: editor.graph,
      description: input.description,
      assetIds,
      // A document that published before it kept its versions follows the one it recorded.
      previousRevisionId: publication?.revisionId ?? null,
      renderThumbnail: input.renderThumbnail
    }
  }
  const selective = await createSelectiveLibraryRevision({
    previous,
    sourceGraph: editor.graph,
    selectedAssetKeys: input.selectedAssetKeys,
    name: input.name,
    description: input.description
  })
  return {
    libraryId: selective.manifest.libraryId,
    name: selective.manifest.name,
    graph: selective.graph,
    assetIds: selective.manifest.assets.map((asset) => asset.sourceId),
    keepLayerIdentities: true,
    previousRevisionId: selective.manifest.previousRevisionId,
    description: selective.manifest.description,
    publishedAt: selective.manifest.publishedAt,
    renderThumbnail: input.renderThumbnail
  }
}

const PUBLICATION_FIELDS: readonly PluginDataKey[] = [
  OPEN_PENCIL_PLUGIN_DATA.publishedLibraryRevision,
  OPEN_PENCIL_PLUGIN_DATA.sourceLibraryPublication
]

function isPublicationEntry(entry: PluginDataEntry): boolean {
  return PUBLICATION_FIELDS.some((field) => isPluginDataEntry(entry, field))
}

/**
 * Takes the document's publication entries as they are now, and returns what puts them back,
 * leaving the rest of its root metadata, such as a thumbnail set meanwhile, as it is then.
 */
function keepPublicationEntries(editor: EditorStore): () => void {
  const { graph } = editor
  const kept = graph.getNode(graph.rootId)?.pluginData.filter(isPublicationEntry) ?? []
  return () => {
    const root = graph.getNode(graph.rootId)
    if (!root) return
    const others = root.pluginData.filter((entry) => !isPublicationEntry(entry))
    graph.updateNode(root.id, { pluginData: [...others, ...kept] })
  }
}

/**
 * Publishes the document as a library: the version goes into the document itself, and to the
 * target where there is one. A document with somewhere to write is saved, so the file is the
 * library, and its place notes it: a bucket notes which of its documents publishes the library,
 * and this computer keeps the library file to offer it in Browse libraries.
 */
export async function publishDocumentLibrary(
  asked: EditorStore,
  target: PublicationTarget | null,
  input: PublishSelectedInput
): Promise<ComponentLibraryRevision> {
  // The document itself, which the publication stays with though another tab comes to the front.
  const editor = ownEditorStore(asked)
  const publication = await publicationInput(editor, target, input)
  const revision = target
    ? await target.publishRevision(publication)
    : await createLibraryRevision(publication)
  const restore = keepPublicationEntries(editor)
  keepLibraryPublication(editor.graph, revision)
  editor.markDocumentChanged()
  // A document with nowhere to write keeps the version until the person saves it somewhere.
  if (!editor.hasWritableSource()) return revision
  // A library file is the library: one that could not be saved goes back to what it published,
  // so publishing again offers the same changes.
  const unpublish = () => {
    if (!target) restore()
  }
  savingPublication.add(editor)
  const saved = await editor
    .saveFigFile()
    .catch((error: unknown) => {
      unpublish()
      throw error
    })
    .finally(() => savingPublication.delete(editor))
  if (!saved) {
    unpublish()
    throw new LibraryNotSavedError()
  }
  const bucket = documentBucket(editor)
  if (bucket) noteOnceUploaded(editor, bucket, revision)
  const file = documentLibraryFile(editor)
  // Only so Browse libraries offers the file here; the publication stands without it.
  if (file) {
    await keepPickedFile(file, librarySummary(revision.manifest)).catch((error: unknown) => {
      console.warn('[Libraries] Could not keep the library file to offer it', error)
    })
  }
  return revision
}
