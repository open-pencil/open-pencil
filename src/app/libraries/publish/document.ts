import {
  createLibraryRevision,
  createSelectiveLibraryRevision,
  discoverPublishableLibraryChanges,
  ensureLibraryAssetKeys,
  librarySummary,
  publishableLibraryAssets,
  readPublishedLibraryRevision,
  readSourceLibraryPublication,
  writePublishedLibraryRevision,
  writeSourceLibraryPublication,
  type ComponentLibraryRevision,
  type LibraryAssetChange,
  type LibraryCatalog,
  type LibraryThumbnailRenderer,
  type PublishLibraryInput
} from '@open-pencil/core/library'
import type { SourceLibraryPublication } from '@open-pencil/scene-graph'

import type { EditorStore } from '@/app/editor/session'
import type { LibraryPublicationState } from '@/app/libraries/catalog/cloud'
import { documentBucket, noteBucketLibrary } from '@/app/libraries/places/bucket'
import { documentLibraryFile, keepPickedFile } from '@/app/libraries/places/files'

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
  editor: EditorStore,
  target: PublicationTarget | null
): Promise<SourceLibraryPublication | null> {
  const publication = readSourceLibraryPublication(editor.graph)
  if (!publication) return null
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
 * The version the document last published: the one it keeps itself, or, for a document that
 * published before documents kept it, the target's.
 */
async function previousPublished(
  editor: EditorStore,
  target: PublicationTarget | null,
  publication: SourceLibraryPublication
): Promise<ComponentLibraryRevision> {
  const kept = await readPublishedLibraryRevision(editor.graph)
  if (kept?.manifest.revisionId === publication.revisionId) return kept
  if (!target) {
    throw new Error(`The document no longer holds the version it published: ${publication.name}`)
  }
  return target.getRevision(publication.libraryId, publication.revisionId)
}

export async function discoverPublicationChanges(
  editor: EditorStore,
  target: PublicationTarget | null
): Promise<{ publication: SourceLibraryPublication | null; changes: LibraryAssetChange[] }> {
  const publication = await reconcilePublication(editor, target)
  if (!publication) return { publication: null, changes: [] }
  const previous = await previousPublished(editor, target, publication)
  const { changes } = await discoverPublishableLibraryChanges(previous, editor.graph)
  return { publication, changes }
}

/** The publication `input` makes of the document, on the version it published before or anew. */
async function publicationInput(
  editor: EditorStore,
  target: PublicationTarget | null,
  input: PublishSelectedInput
): Promise<PublishLibraryInput> {
  const reconciled = await reconcilePublication(editor, target)
  // Published under another ID, as a copy of a library's file is, the document starts a library.
  const publication = reconciled?.libraryId === input.libraryId ? reconciled : null
  if (!publication) {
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
      renderThumbnail: input.renderThumbnail
    }
  }
  const selective = await createSelectiveLibraryRevision({
    previous: await previousPublished(editor, target, publication),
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

/**
 * Publishes the document as a library: the version goes into the document itself, and to the
 * target where there is one. A document with somewhere to write is saved, so the file is the
 * library, and its place notes it: a bucket notes which of its documents publishes the library,
 * and this computer keeps the library file to offer it in Browse libraries.
 */
export async function publishDocumentLibrary(
  editor: EditorStore,
  target: PublicationTarget | null,
  input: PublishSelectedInput
): Promise<ComponentLibraryRevision> {
  const publication = await publicationInput(editor, target, input)
  const revision = target
    ? await target.publishRevision(publication)
    : await createLibraryRevision(publication)
  writePublishedLibraryRevision(editor.graph, revision)
  writeSourceLibraryPublication(editor.graph, {
    libraryId: revision.manifest.libraryId,
    revisionId: revision.manifest.revisionId,
    name: revision.manifest.name
  })
  editor.markDocumentChanged()
  // A document with nowhere to write keeps the version until the person saves it somewhere.
  if (!editor.hasWritableSource() || !(await editor.saveFigFile())) return revision
  const bucket = documentBucket(editor)
  if (bucket) await noteBucketLibrary(bucket, revision)
  const file = documentLibraryFile(editor)
  // Only so Browse libraries offers the file here; the publication stands without it.
  if (file) {
    await keepPickedFile(file, librarySummary(revision.manifest)).catch((error: unknown) => {
      console.warn('[Libraries] Could not keep the library file to offer it', error)
    })
  }
  return revision
}
