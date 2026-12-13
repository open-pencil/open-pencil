import { onScopeDispose } from 'vue'

import {
  readPublishedLibraryRevision,
  readSourceLibraryPublication,
  type ComponentLibraryRevision
} from '@open-pencil/core/library'
import type { SourceLibraryPublication } from '@open-pencil/scene-graph'
import { createKeyedMutex } from '@open-pencil/std/async'
import { messageStores } from '@open-pencil/vue/i18n'

import type { EditorStore } from '@/app/editor/session'
import { libraryKey } from '@/app/libraries/keys'
import {
  BucketLibraryTakenError,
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
  // Written in its turn, behind any note of the library still being written, which Publish does
  // not wait for.
  if (await bucketDocumentUploaded(bucket).catch(() => false)) {
    void noteKeptPublication(editor, bucket, publication)
  }
  return false
}

/** One note of a library at a time, per bucket, so an older one never lands after a newer one. */
const noting = createKeyedMutex<string>()

/**
 * Notes `revision` in the bucket in its turn among the notes of its library, while `editor`'s
 * document still publishes it: one queued behind a later publication's leaves that one. A note
 * that can't be written says so, with Retry; one refused because another document of the bucket
 * publishes the ID is that document's, and is left.
 */
async function noteCurrent(
  editor: EditorStore,
  bucket: DocumentBucket,
  revision: ComponentLibraryRevision,
  published = false
): Promise<void> {
  const key = libraryKey(bucket.endpoint, bucket.bucket, revision.manifest.libraryId)
  try {
    await noting.run(key, async () => {
      const current = readSourceLibraryPublication(editor.graph)
      if (current?.revisionId !== revision.manifest.revisionId) return
      await noteBucketLibrary(bucket, revision)
    })
  } catch (error) {
    console.warn('[Libraries] Could not note the library in its bucket', error)
    const messages = messageStores['panels/libraries'].get()
    if (error instanceof BucketLibraryTakenError) {
      // Lost to another document that published the ID first: the person who just published
      // hears of it, and picks another ID; a repair in the background leaves that note be.
      if (published) {
        toast.error(messages.libraryIdTakenInBucket({ id: revision.manifest.libraryId }))
      }
      return
    }
    toast.error(messages.libraryNotNoted({ name: revision.manifest.name }), {
      label: messages.retryLibrary,
      run: (toastId) => {
        toast.remove(toastId)
        void noteCurrent(editor, bucket, revision, published)
      }
    })
  }
}

/** Notes in the bucket the version the document keeps, where it is `publication`'s. */
async function noteKeptPublication(
  editor: EditorStore,
  bucket: DocumentBucket,
  publication: SourceLibraryPublication
): Promise<void> {
  const kept = await readPublishedLibraryRevision(editor.graph).catch(() => null)
  if (kept?.manifest.revisionId === publication.revisionId) await noteCurrent(editor, bucket, kept)
}

/**
 * Notes `revision` in the bucket of `editor`'s document, if it is kept in one, once the bucket
 * holds the document that publishes it: a note never names a version the bucket's document does
 * not hold, and an upload that fails leaves the note as it was, for the next Publish to bring up
 * to date.
 */
export function noteInBucketOnceUploaded(
  editor: EditorStore,
  revision: ComponentLibraryRevision,
  published = false
): void {
  const bucket = documentBucket(editor)
  if (!bucket) return
  const stopWaiting = onceBucketDocumentUploaded(bucket, () => {
    void noteCurrent(editor, bucket, revision, published)
  })
  // A closed document waits no more, and keeps neither itself nor the revision alive.
  const registered = editor.runInScope(() => {
    onScopeDispose(stopWaiting)
    return true
  })
  if (!registered) stopWaiting()
}

/**
 * Notes in its new bucket the library a document already publishes, once saved there, as a
 * document published before it was saved anywhere is: its bucket lists libraries by their notes.
 */
export async function noteKeptPublicationOnceUploaded(editor: EditorStore): Promise<void> {
  const publication = readSourceLibraryPublication(editor.graph)
  if (!publication || !documentBucket(editor)) return
  const kept = await readPublishedLibraryRevision(editor.graph).catch(() => null)
  if (kept?.manifest.revisionId === publication.revisionId) noteInBucketOnceUploaded(editor, kept)
}
