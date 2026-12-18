import {
  CLOUD_API_MAX_BODY_BYTES,
  type CommitImageUploadsInput,
  type ObjectUploadTarget
} from '#cloud/contract'
import { chunk, limitAsync, sumBy } from 'es-toolkit'

import type { CloudAPIClient } from '../api'
import { putCloudObject, type CloudObjectFetch } from './objects'

const IMAGE_UPLOAD_CONCURRENCY = 4
// Keep upload URLs fresh and commit progress before requesting another batch.
const IMAGE_OFFER_BATCH = 64
/** How much of a request one image commit may fill: each upload brings its parts' ETags. */
const IMAGE_COMMIT_BYTES = CLOUD_API_MAX_BODY_BYTES / 2

/** What one upload adds to a commit besides its parts: its keys, its ID, and its checksum. */
const UPLOAD_ENTRY_BYTES = 256
/** What one part adds besides its ETag: its keys, a part number up to 10,000, and escaped quotes. */
const PART_ENTRY_BYTES = 48

type ImageCommitUpload = CommitImageUploadsInput['uploads'][number]

/**
 * At most what an upload adds to a commit's body: fixed room for its fields, and the lengths of
 * the strings the object store chose, its multipart upload's ID and each part's ETag.
 */
function commitEntryBytes(upload: ImageCommitUpload): number {
  const multipart = upload.multipart
  if (!multipart) return UPLOAD_ENTRY_BYTES
  return (
    UPLOAD_ENTRY_BYTES +
    multipart.uploadId.length +
    sumBy(multipart.parts, (part) => PART_ENTRY_BYTES + part.etag.length)
  )
}

/** Uploads in commits that each stay under `IMAGE_COMMIT_BYTES` once sent. */
export function imageCommitBatches<T extends ImageCommitUpload>(uploads: readonly T[]): T[][] {
  const batches: T[][] = []
  let batch: T[] = []
  let bytes = 0
  for (const upload of uploads) {
    const size = commitEntryBytes(upload)
    if (batch.length > 0 && bytes + size > IMAGE_COMMIT_BYTES) {
      batches.push(batch)
      batch = []
      bytes = 0
    }
    batch.push(upload)
    bytes += size
  }
  if (batch.length > 0) batches.push(batch)
  return batches
}

/**
 * Uploads the images the document's workspace lacks: the server answers with uploads for those
 * only, and they are committed together once their bytes are in place.
 */
export async function uploadCloudImages(input: {
  cloud: Pick<CloudAPIClient, 'requestImageUploads' | 'commitImageUploads'>
  documentId: string
  images: { checksum: string; bytes: Uint8Array }[]
  objectFetch: CloudObjectFetch
  signal?: AbortSignal
  onBatchCommitted?: (bytes: number) => void
}): Promise<void> {
  if (input.images.length === 0) return
  const byChecksum = new Map(input.images.map((image) => [image.checksum, image.bytes]))
  const put = limitAsync(
    (target: ObjectUploadTarget, bytes: Uint8Array) =>
      putCloudObject(target, { bytes, objectFetch: input.objectFetch, signal: input.signal }),
    IMAGE_UPLOAD_CONCURRENCY
  )
  for (const entries of chunk([...byChecksum], IMAGE_OFFER_BATCH)) {
    input.signal?.throwIfAborted()
    const offers = await input.cloud.requestImageUploads(input.documentId, {
      images: entries.map(([checksum, bytes]) => ({ checksum, byteSize: bytes.byteLength }))
    })
    const uploaded = await Promise.all(
      offers.map(async (offer) => {
        const bytes = byChecksum.get(offer.checksum)
        if (!bytes) throw new Error('The server offered an upload for an image this save lacks')
        const multipart = await put(offer.upload, bytes)
        return { uploadId: offer.uploadId, checksum: offer.checksum, multipart }
      })
    )
    // As few commits as fit the server's body limit, in turn, however many images a save adds.
    for (const batch of imageCommitBatches(uploaded)) {
      await input.cloud.commitImageUploads(input.documentId, batch)
    }
    input.onBatchCommitted?.(sumBy(entries, ([, bytes]) => bytes.byteLength))
  }
}
