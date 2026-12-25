import { sumBy } from 'es-toolkit'
import * as v from 'valibot'

import { LibraryRevisionConflictError } from '@open-pencil/core/library'
import { extractFigThumbnailFromReader } from '@open-pencil/fig'
import { appendAll } from '@open-pencil/std/arrays'
import { errorMessage } from '@open-pencil/std/errors'
import { compareCodeUnits } from '@open-pencil/std/strings'

import { isTauri } from '@/app/tauri/env'

import { StorageDocumentNotFoundError } from '../errors'
import {
  NAMESPACE_MARKER_BODY,
  STORAGE_DOCUMENTS_PREFIX,
  STORAGE_NAMESPACE,
  STORAGE_NAMESPACE_MARKER,
  documentFigKey,
  documentIdFromFigKey,
  documentMetaKey
} from '../namespace'
import type {
  StorageAdapter,
  StorageDocument,
  StorageDocumentMetadata,
  StorageProviderRuntime
} from '../types'
import {
  S3HttpError,
  deleteObject,
  getObject,
  getObjectValue,
  getObjectRange,
  headObject,
  headObjectETag,
  headObjectSize,
  listObjects,
  putObject
} from './client'
import { CloudCORSError, formatBrowserCORSHelpMessage, isLikelyCORSOrNetworkError } from './cors'
import { S3_ADDRESSING_STYLES, type S3CompatibleConfig, type S3ConnectionResult } from './types'

const ENDPOINT_FIELD = 'endpoint'
const BUCKET_FIELD = 'bucket'
const REGION_FIELD = 'region'
const ADDRESSING_FIELD = 'addressing'
const ACCESS_KEY_FIELD = 'access-key-id'
const SECRET_KEY_FIELD = 'secret-access-key'

function requiredPreference(runtime: StorageProviderRuntime, field: string): string {
  const value = runtime.preferences[field]?.trim()
  if (!value) throw new Error(`S3 ${field} is required`)
  return value
}

async function resolveConfig(runtime: StorageProviderRuntime): Promise<S3CompatibleConfig> {
  const [accessKeyId, secretAccessKey] = await Promise.all([
    runtime.resolveCredential(ACCESS_KEY_FIELD),
    runtime.resolveCredential(SECRET_KEY_FIELD)
  ])
  if (!accessKeyId || !secretAccessKey) throw new Error('S3 credentials are required')

  const region = runtime.preferences[REGION_FIELD]?.trim()
  return {
    endpoint: requiredPreference(runtime, ENDPOINT_FIELD),
    bucket: requiredPreference(runtime, BUCKET_FIELD),
    accessKeyId,
    secretAccessKey,
    addressing: S3_ADDRESSING_STYLES.find(
      (style) => style === runtime.preferences[ADDRESSING_FIELD]
    ),
    ...(region ? { region } : {})
  }
}

/** Each field falls back on its own; only a document with both fields is authoritative. */
const documentMetadataSchema = v.pipe(
  v.string(),
  v.parseJson(),
  v.object({
    name: v.fallback(
      v.nullable(
        v.pipe(
          v.string(),
          v.check((name) => name.trim() !== '')
        )
      ),
      null
    ),
    updatedAt: v.fallback(v.nullable(v.pipe(v.string(), v.nonEmpty())), null)
  })
)

function parseMetadata(
  bytes: Uint8Array | null,
  fallback: StorageDocumentMetadata
): { metadata: StorageDocumentMetadata; authoritative: boolean } {
  if (!bytes) return { metadata: fallback, authoritative: false }
  const parsed = v.safeParse(documentMetadataSchema, new TextDecoder().decode(bytes))
  if (!parsed.success) return { metadata: fallback, authoritative: false }
  const { name, updatedAt } = parsed.output
  return {
    metadata: { name: name ?? fallback.name, updatedAt: updatedAt ?? fallback.updatedAt },
    authoritative: name !== null && updatedAt !== null
  }
}

function connectionErrorMessage(error: unknown, isCORS: boolean): string {
  if (isCORS) return formatBrowserCORSHelpMessage()
  return errorMessage(error)
}

async function ensureNamespace(config: S3CompatibleConfig): Promise<void> {
  if (await headObject(config, STORAGE_NAMESPACE_MARKER)) return
  try {
    await putObject(config, STORAGE_NAMESPACE_MARKER, NAMESPACE_MARKER_BODY, 'application/json')
  } catch (error) {
    if (error instanceof S3HttpError && (error.status === 403 || error.status === 401)) {
      throw new Error('Cannot write to this bucket. Check access permissions and bucket name.')
    }
    throw error
  }
}

export interface S3StorageAdapter extends StorageAdapter {
  testConnection(): Promise<S3ConnectionResult>
}

export function createS3StorageAdapter(runtime: StorageProviderRuntime): S3StorageAdapter {
  return {
    async testConnection() {
      const config = await resolveConfig(runtime)
      try {
        await ensureNamespace(config)
        await listObjects(config, STORAGE_DOCUMENTS_PREFIX)
      } catch (error) {
        const isCORS =
          error instanceof CloudCORSError || (!isTauri() && isLikelyCORSOrNetworkError(error))
        return {
          ok: false,
          message: connectionErrorMessage(error, isCORS),
          corsApplied: false,
          isCORSFailure: isCORS,
          corsError: null
        }
      }

      return {
        ok: true,
        message: 'Connected. Storage namespace is ready.',
        corsApplied: false,
        isCORSFailure: false,
        corsError: null
      }
    },

    async listDocuments() {
      const config = await resolveConfig(runtime)
      const objects = await listObjects(config, STORAGE_DOCUMENTS_PREFIX)
      const entries = objects
        .map((object) => {
          const id = documentIdFromFigKey(object.key)
          return id ? { id, lastModified: object.lastModified } : null
        })
        .filter((entry): entry is { id: string; lastModified: string | null } => entry !== null)

      const documents: StorageDocument[] = []
      // Bound sidecar reads so large buckets do not open hundreds of requests at once.
      for (let offset = 0; offset < entries.length; offset += 12) {
        const batch = entries.slice(offset, offset + 12)
        appendAll(
          documents,
          await Promise.all(
            batch.map(async ({ id, lastModified }) => {
              const fallback = {
                name: id,
                updatedAt: lastModified ?? new Date(0).toISOString()
              }
              const metadataBytes = await getObject(config, documentMetaKey(id)).catch(
                (error: unknown) => {
                  console.warn('[Storage] Document metadata fetch failed:', id, error)
                  return null
                }
              )
              const { metadata, authoritative } = parseMetadata(metadataBytes, fallback)
              return {
                id,
                ...metadata,
                metadataAuthoritative: authoritative
              } satisfies StorageDocument
            })
          )
        )
      }
      return documents.sort((first, second) => compareCodeUnits(second.updatedAt, first.updatedAt))
    },

    async getDocument(id, onProgress, signal) {
      signal?.throwIfAborted()
      const config = await resolveConfig(runtime)
      signal?.throwIfAborted()
      const bytes = await getObject(
        config,
        documentFigKey(id),
        onProgress
          ? (progress) =>
              onProgress({
                transferredBytes: progress.receivedBytes,
                totalBytes: progress.totalBytes
              })
          : undefined,
        signal
      )
      if (!bytes) throw new StorageDocumentNotFoundError(`Document not found: ${id}`)
      // Buckets do not record which version a copy came from, so S3 documents are last-writer-wins.
      return { bytes, revision: null }
    },

    async putDocument(id, bytes, metadata, onProgress) {
      const config = await resolveConfig(runtime)
      await putObject(
        config,
        documentFigKey(id),
        bytes,
        'application/octet-stream',
        onProgress
          ? (progress) =>
              onProgress({
                transferredBytes: progress.sentBytes,
                totalBytes: progress.totalBytes
              })
          : undefined
      )
      await putObject(
        config,
        documentMetaKey(id),
        JSON.stringify({
          name: metadata.name,
          updatedAt: metadata.updatedAt || new Date().toISOString()
        }),
        'application/json'
      )
      return { revision: null }
    },

    async getDocumentMetadata(id) {
      const config = await resolveConfig(runtime)
      const bytes = await getObject(config, documentMetaKey(id))
      if (!bytes) return null
      const parsed = parseMetadata(bytes, {
        name: id,
        updatedAt: new Date(0).toISOString()
      })
      return parsed.authoritative ? parsed.metadata : null
    },

    async getDocumentObject(id) {
      return getObjectValue(await resolveConfig(runtime), documentFigKey(id))
    },

    async getDocumentRevision(id) {
      return headObjectETag(await resolveConfig(runtime), documentFigKey(id))
    },

    async deleteDocument(id) {
      const config = await resolveConfig(runtime)
      const results = await Promise.allSettled([
        deleteObject(config, documentFigKey(id)),
        deleteObject(config, documentMetaKey(id))
      ])
      const failure = results.find(
        (result): result is PromiseRejectedResult => result.status === 'rejected'
      )
      if (failure) throw failure.reason
    },

    async getUsage() {
      const config = await resolveConfig(runtime)
      const objects = await listObjects(config, `${STORAGE_NAMESPACE}/`)
      return {
        bytesUsed: sumBy(objects, (object) => object.size ?? 0),
        objectCount: objects.length,
        documentCount: objects.filter((object) => documentIdFromFigKey(object.key)).length
      }
    },

    async getThumbnail(id) {
      const config = await resolveConfig(runtime)
      const figKey = documentFigKey(id)
      const size = await headObjectSize(config, figKey)
      if (size == null) return null
      return extractFigThumbnailFromReader({
        size,
        async read(start: number, endExclusive: number) {
          return (await getObjectRange(config, figKey, start, endExclusive)) ?? new Uint8Array()
        }
      })
    },

    libraryObjects: {
      async getObject(key) {
        return getObject(await resolveConfig(runtime), key)
      },
      async getObjectValue(key) {
        return getObjectValue(await resolveConfig(runtime), key)
      },
      async putObject(key, bytes, contentType, options) {
        try {
          await putObject(await resolveConfig(runtime), key, bytes, contentType, undefined, options)
        } catch (error) {
          if (error instanceof S3HttpError && (error.status === 409 || error.status === 412)) {
            throw new LibraryRevisionConflictError()
          }
          throw error
        }
      },
      async listObjects(prefix) {
        return (await listObjects(await resolveConfig(runtime), prefix)).map((object) => ({
          key: object.key,
          size: object.size,
          etag: null
        }))
      }
    }
  }
}
