import * as v from 'valibot'

import {
  librarySummary,
  librarySummarySchema,
  type ComponentLibraryRevision,
  type LibrarySummary
} from '@open-pencil/core/library'
import type { LibraryLocation } from '@open-pencil/scene-graph'

import type { EditorStore } from '@/app/editor/session'
import { storageLocationOf } from '@/app/integrations/storage/location'
import { libraryPointerKey, STORAGE_LIBRARIES_PREFIX } from '@/app/integrations/storage/namespace'
import { readStoragePreferences } from '@/app/integrations/storage/preferences'
import { createStorageAdapter } from '@/app/integrations/storage/runtime'
import type {
  LibraryObjectStore,
  LibraryObjectWriteOptions,
  StorageAdapter
} from '@/app/integrations/storage/types'
import {
  bucketLibraryDocument,
  LibraryDocumentCatalogs,
  type LibraryDocumentCatalog
} from '@/app/libraries/catalog/library-document'
import { libraryKey } from '@/app/libraries/keys'
import { getLocalCanvasStore } from '@/app/storage/local-store'
import { onStorageWorkspaceEvent } from '@/app/storage/workspace/events'

const S3_PROVIDER = 's3-compatible'
const textDecoder = new TextDecoder()
const textEncoder = new TextEncoder()

export type BucketLocation = Extract<LibraryLocation, { kind: 'bucket' }>

/** A bucket's note of which of its documents publishes a library, and as what. */
const libraryPointerSchema = v.pipe(
  v.string(),
  v.parseJson(),
  v.object({ documentId: v.string(), summary: librarySummarySchema })
)

/** The bucket a document is stored in, with what reads it; null outside a bucket. */
export interface DocumentBucket {
  endpoint: string
  bucket: string
  documentId: string
  adapter: StorageAdapter
  objects: LibraryObjectStore
}

export function documentBucket(editor: EditorStore): DocumentBucket | null {
  const binding = editor.getStorageBinding()
  if (binding?.providerId !== S3_PROVIDER) return null
  const preferences = readStoragePreferences(S3_PROVIDER)
  const field = (id: string) => (Object.hasOwn(preferences, id) ? preferences[id].trim() : '')
  const endpoint = field('endpoint')
  const bucket = field('bucket')
  if (!endpoint || !bucket) return null
  const adapter = createStorageAdapter(storageLocationOf(binding))
  const objects = adapter.libraryObjects
  if (!objects) return null
  return { endpoint, bucket, documentId: binding.documentId, adapter, objects }
}

/**
 * What this device last saved of the document: its local revision, and whether the bucket holds
 * it, its upload done; null for a document this device keeps nothing of.
 */
export async function bucketDocumentSave(
  bucket: DocumentBucket
): Promise<{ revision: number; uploaded: boolean } | null> {
  const meta = await getLocalCanvasStore().getMeta(bucket.documentId)
  return meta ? { revision: meta.revision, uploaded: meta.syncStatus === 'synced' } : null
}

/** Whether the bucket holds what this device last saved of the document: its upload is done. */
export async function bucketDocumentUploaded(bucket: DocumentBucket): Promise<boolean> {
  return (await bucketDocumentSave(bucket))?.uploaded ?? false
}

/**
 * Runs `then` once the bucket holds the save this device made of the document last, before this
 * call, or a later one: now, where its upload is done, or once it is. An upload that never
 * finishes never runs it; the returned function stops waiting.
 */
export function onceBucketDocumentUploaded(bucket: DocumentBucket, then: () => void): () => void {
  let waiting = true
  // The save to wait for: the one made last before this call. A read that failed is made again
  // on the next check, where it finds that save or a later one, which holds it too.
  let awaited: Promise<number> | null = null
  const awaitedRevision = () =>
    (awaited ??= bucketDocumentSave(bucket).then(
      (save) => save?.revision ?? 0,
      (error: unknown) => {
        awaited = null
        throw error
      }
    ))
  const check = async () => {
    const [revision, save] = await Promise.all([awaitedRevision(), bucketDocumentSave(bucket)])
    if (!waiting || !save?.uploaded || save.revision < revision) return
    stopWaiting()
    then()
  }
  const checkNow = () => {
    check().catch((error: unknown) => {
      console.warn('[Libraries] Could not read the document’s upload', error)
    })
  }
  // Listened for first, so an upload that ends while the first check runs is not missed.
  const stopListening = onStorageWorkspaceEvent((event) => {
    if (event.kind === 'synced' && event.documentId === bucket.documentId) checkNow()
  })
  function stopWaiting() {
    waiting = false
    stopListening()
  }
  checkNow()
  return stopWaiting
}

/** Whether `location` names a document in the bucket `bucket` is. */
export function inBucket(bucket: DocumentBucket, location: BucketLocation): boolean {
  return location.endpoint === bucket.endpoint && location.bucket === bucket.bucket
}

const bucketCatalogs = new LibraryDocumentCatalogs()

/**
 * The library a document in the bucket publishes, read from that document. One catalog a document,
 * so reading it again asks only whether it changed.
 */
export function bucketLibraryCatalog(
  bucket: DocumentBucket,
  location: BucketLocation
): LibraryDocumentCatalog {
  const key = libraryKey(bucket.endpoint, bucket.bucket, location.documentId)
  return bucketCatalogs.get(key, () => bucketLibraryDocument(bucket.adapter, location.documentId))
}

/** The libraries the bucket's documents publish, as the bucket notes them. */
export async function bucketLibraries(
  bucket: DocumentBucket
): Promise<Array<{ summary: LibrarySummary; location: BucketLocation }>> {
  const objects = await bucket.objects.listObjects(STORAGE_LIBRARIES_PREFIX)
  const pointers = await Promise.all(
    objects.map(async ({ key }) => {
      const bytes = await bucket.objects.getObject(key)
      const parsed = bytes && v.safeParse(libraryPointerSchema, textDecoder.decode(bytes))
      return parsed?.success ? [parsed.output] : []
    })
  )
  return pointers.flat().map(({ documentId, summary }) => ({
    summary,
    location: { kind: 'bucket', endpoint: bucket.endpoint, bucket: bucket.bucket, documentId }
  }))
}

/** What the bucket notes of a library ID, read with the version of its note to write over. */
export interface BucketLibraryOwner {
  /** The document of the bucket the ID belongs to; null while none publishes it. */
  documentId: string | null
  /** The version of the library the note names. */
  revisionId: string | null
  /** Whether there is a note at all, though one that can't be read names no document. */
  noted: boolean
  etag: string | null
}

/** The document of the bucket a library ID belongs to, if any, and its note's version. */
export async function bucketLibraryOwner(
  bucket: DocumentBucket,
  libraryId: string
): Promise<BucketLibraryOwner> {
  const key = libraryPointerKey(libraryId)
  const kept = bucket.objects.getObjectValue
    ? await bucket.objects.getObjectValue(key)
    : { bytes: await bucket.objects.getObject(key), etag: null }
  const parsed = kept.bytes && v.safeParse(libraryPointerSchema, textDecoder.decode(kept.bytes))
  const pointer = parsed?.success ? parsed.output : null
  return {
    documentId: pointer?.documentId ?? null,
    revisionId: pointer?.summary.latestRevisionId ?? null,
    noted: kept.bytes !== null,
    etag: kept.etag
  }
}

/**
 * A note is created only while there is none, and updated only as it was read; one that can't be
 * read names no document, so it is written over as it was read.
 */
function writeCondition(owner: BucketLibraryOwner): LibraryObjectWriteOptions | undefined {
  if (!owner.noted) return { ifNoneMatch: '*' }
  return owner.etag ? { ifMatch: owner.etag } : undefined
}

/** Another document of the bucket publishes the library ID, which stays that document's. */
export class BucketLibraryTakenError extends Error {
  constructor(libraryId: string) {
    super(`Another document in this bucket publishes ${libraryId}`)
    this.name = 'BucketLibraryTakenError'
  }
}

function takenError(libraryId: string): Error {
  return new BucketLibraryTakenError(libraryId)
}

/**
 * Notes in the bucket that the document publishes `revision`. A library ID belongs to the first
 * document of the bucket that published it, so another document's is refused; the first note is
 * written only while there is none, so of two documents publishing a new ID at once one is.
 */
export async function noteBucketLibrary(
  bucket: DocumentBucket,
  revision: ComponentLibraryRevision
): Promise<void> {
  const { libraryId } = revision.manifest
  const owner = await bucketLibraryOwner(bucket, libraryId)
  if (owner.documentId && owner.documentId !== bucket.documentId) throw takenError(libraryId)
  const pointer = { documentId: bucket.documentId, summary: librarySummary(revision.manifest) }
  const condition = writeCondition(owner)
  try {
    await bucket.objects.putObject(
      libraryPointerKey(libraryId),
      textEncoder.encode(JSON.stringify(pointer)),
      'application/json',
      condition
    )
  } catch (error) {
    const now = await bucketLibraryOwner(bucket, libraryId).catch(() => null)
    if (now?.documentId && now.documentId !== bucket.documentId) throw takenError(libraryId)
    throw error
  }
}
