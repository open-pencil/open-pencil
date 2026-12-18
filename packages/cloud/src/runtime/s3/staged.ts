import type {
  AbortObjectUploadInput,
  CompleteObjectUploadInput,
  CreateObjectUploadInput,
  ObjectMultipartUpload
} from '#cloud/server/objects'
import {
  DeleteObjectCommand,
  GetObjectCommand,
  PutObjectCommand,
  type S3Client
} from '@aws-sdk/client-s3'
import { getSignedUrl as getSignedURL } from '@aws-sdk/s3-request-presigner'
import { sha256 } from '@noble/hashes/sha2.js'
import { limitAsync } from 'es-toolkit'
import { fromUint8Array } from 'js-base64'

// The corporate ingress accepts 1 MiB, below S3's minimum non-final part size.
// Stage independent objects so existing clients can use the normal multipart contract.
export const STAGED_PART_BYTES = 1024 * 1024
export const STAGED_PREFIX = 'staged-v1:'
const MAX_BYTES = 256 * STAGED_PART_BYTES
const keyFor = (key: string, number: number) => `.openpencil/parts/${key}/${number}`

function descriptor(uploadId: string) {
  const [, size, checksum] = uploadId.split(':')
  const bytes = Number(size)
  if (
    !Number.isSafeInteger(bytes) ||
    bytes <= STAGED_PART_BYTES ||
    bytes > MAX_BYTES ||
    !checksum
  ) {
    throw new Error('Invalid staged upload')
  }
  return { bytes, checksum, count: Math.ceil(bytes / STAGED_PART_BYTES) }
}

export function stagedUploads(client: S3Client, signer: S3Client, bucket: string) {
  const remove = limitAsync(async (key: string) => {
    await client.send(new DeleteObjectCommand({ Bucket: bucket, Key: key }))
  }, 4)

  async function clear({ key, uploadId }: AbortObjectUploadInput) {
    const { count } = descriptor(uploadId)
    await Promise.all(Array.from({ length: count }, (_, i) => remove(keyFor(key, i + 1))))
  }

  async function create(input: CreateObjectUploadInput): Promise<ObjectMultipartUpload> {
    if (input.contentType !== 'application/octet-stream')
      throw new Error('Invalid staged content type')
    const uploadId = STAGED_PREFIX + input.byteSize + ':' + input.checksum
    const { count } = descriptor(uploadId)
    const expiresIn = Math.max(1, Math.floor((input.expiresAt.getTime() - Date.now()) / 1000))
    const parts = await Promise.all(
      Array.from({ length: count }, async (_, i) => {
        const partNumber = i + 1
        const url = await getSignedURL(
          signer,
          new PutObjectCommand({
            Bucket: bucket,
            Key: keyFor(input.key, partNumber),
            ContentLength: Math.min(STAGED_PART_BYTES, input.byteSize - i * STAGED_PART_BYTES)
          }),
          { expiresIn }
        )
        return { partNumber, url, method: 'PUT' as const, headers: {} }
      })
    )
    return {
      kind: 'multipart',
      uploadId,
      partSize: STAGED_PART_BYTES,
      parts,
      expiresAt: input.expiresAt.toISOString()
    }
  }

  // Bound memory even when a commit contains many large images. The upload ID
  // has already been matched to the database row by finalizeUpload.
  const complete = limitAsync(
    async (
      input: CompleteObjectUploadInput,
      write: (bytes: Uint8Array, checksum: string) => Promise<void>
    ) => {
      const { key, parts } = input
      const { bytes, count, checksum } = descriptor(input.uploadId)
      if (parts.length !== count || parts.some((part, i) => part.partNumber !== i + 1))
        throw new Error('Incomplete staged upload')
      const output = new Uint8Array(bytes)
      for (const part of parts) {
        const offset = (part.partNumber - 1) * STAGED_PART_BYTES
        const expected = Math.min(bytes - offset, STAGED_PART_BYTES)
        const result = await client.send(
          new GetObjectCommand({
            Bucket: bucket,
            Key: keyFor(key, part.partNumber),
            IfMatch: part.etag
          })
        )
        if (!result.Body || result.ContentLength !== expected) {
          await result.Body?.transformToWebStream().cancel()
          throw new Error('Unexpected staged part size')
        }
        output.set(await result.Body.transformToByteArray(), offset)
      }
      if (fromUint8Array(sha256(output)) !== checksum)
        throw new Error('Staged object checksum mismatch')
      await write(output, checksum)
    },
    1
  )
  return { create, complete, clear }
}
