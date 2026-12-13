import { onScopeDispose } from 'vue'

import {
  readPublishedLibraryRevision,
  readSourceLibraryPublication,
  type ComponentLibraryRevision
} from '@open-pencil/core/library'
import type { SourceLibraryPublication } from '@open-pencil/scene-graph'
import { messageStores } from '@open-pencil/vue/i18n'

import type { EditorStore } from '@/app/editor/session'
import {
  bucketDocumentUploaded,
  bucketLibraryOwner,
  documentBucket,
  noteBucketLibrary,
  onceBucketDocumentUploaded,
  type DocumentBucket
} from '@/app/libraries/places/bucket'
import { toast } from '@/app/shell/ui'

/**
 * The documents whose publication is being saved: until the save ends, the version a document
 * keeps may still go back, so no note is written from it.
 */
const savingPublication = new WeakSet<EditorStore>()

/** Runs `save`, the save of `editor`'s publication, with no note written from it meanwhile. */
export async function whileSavingPublication<T>(
  editor: EditorStore,
  save: () => Promise<T>
): Promise<T> {
  savingPublication.add(editor)
  try {
    return await save()
  } finally {
    savingPublication.delete(editor)
  }
}

/**
 * Whether another document of the bucket `editor`'s document is kept in publishes `libraryId`;
 * false outside a bucket, or while the bucket can't be read, whose note then refuses it on publish.
 * Given the document's own `publication`, a note that names an older version, as after a publish
 * whose file was saved but whose note could not be written, is written again from the version the
 * document keeps.
 */
export async function takenInBucket(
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
 * Notes `revision` in the bucket of `editor`'s document, if it is kept in one, once the bucket
 * holds the document that publishes it and while the document still publishes it: a note never
 * names a version the bucket's document does not hold, and an upload that fails leaves the note
 * as it was, for the next Publish to bring up to date. A note that can't be written says so, with
 * Retry.
 */
export function noteInBucketOnceUploaded(
  editor: EditorStore,
  revision: ComponentLibraryRevision
): void {
  const bucket = documentBucket(editor)
  if (!bucket) return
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
