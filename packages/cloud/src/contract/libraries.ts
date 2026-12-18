import * as v from 'valibot'

import {
  checksumSchema,
  CLOUD_PROTOCOL_MAX_UPLOAD_BYTES,
  documentLicenseSchema,
  multipartCommitSchema,
  objectDownloadSchema
} from './documents'
import { DOCUMENT_VERSION_NAME_MAX_LENGTH } from './versions'

/** How long a library's ID may be; the editor names a library by it in the files that use it. */
export const CLOUD_LIBRARY_ID_MAX_LENGTH = 200

/**
 * The ID an editor gave a library when it first published it, kept by every file that uses it. A
 * route names a library by it, so it holds no slash.
 */
export const cloudLibraryIdSchema = v.pipe(
  v.string(),
  v.minLength(1),
  v.maxLength(CLOUD_LIBRARY_ID_MAX_LENGTH),
  v.excludes('/')
)

/** A library revision's ID, the hash the editor gives the revision it publishes. */
const libraryRevisionIdSchema = v.pipe(v.string(), v.minLength(1), v.maxLength(200))

/** What the editor tells the server of the library it publishes, which the workspace lists. */
export const publishedLibrarySchema = v.object({
  libraryId: cloudLibraryIdSchema,
  revisionId: libraryRevisionIdSchema,
  /** The revision this one follows, which must still be the library's newest; null for its first. */
  previousRevisionId: v.nullable(libraryRevisionIdSchema),
  name: v.pipe(v.string(), v.trim(), v.minLength(1), v.maxLength(DOCUMENT_VERSION_NAME_MAX_LENGTH)),
  /** At most what a PostgreSQL `integer` holds, as the version stores it. */
  assetCount: v.pipe(v.number(), v.integer(), v.minValue(0), v.maxValue(2_147_483_647))
})
export type PublishedLibrary = v.InferOutput<typeof publishedLibrarySchema>

/** A library in a workspace: a document, at the version it was last published at. */
export const cloudLibrarySchema = v.object({
  libraryId: cloudLibraryIdSchema,
  revisionId: libraryRevisionIdSchema,
  name: v.string(),
  assetCount: v.pipe(v.number(), v.integer(), v.minValue(0)),
  publishedAt: v.string(),
  documentId: v.pipe(v.string(), v.uuid()),
  versionId: v.pipe(v.string(), v.uuid()),
  /**
   * Whether files may enable it: not while its document is in Trash or taken down, when it is
   * listed only because its ID is still the document's. Servers from before say nothing.
   */
  available: v.optional(v.boolean(), true)
})
export type CloudLibrary = v.InferOutput<typeof cloudLibrarySchema>

/**
 * A library the community gallery publishes, with the license its document is shared under, which
 * the editor shows beside it; servers from before licenses say none.
 */
export const communityLibrarySchema = v.object({
  ...cloudLibrarySchema.entries,
  license: v.optional(v.nullable(documentLicenseSchema), null)
})
export type CommunityLibrary = v.InferOutput<typeof communityLibrarySchema>

/** A library revision's file, where to download it, and what to check it against. */
export const cloudLibraryDownloadSchema = v.object({
  library: cloudLibrarySchema,
  checksum: checksumSchema,
  byteSize: v.pipe(v.number(), v.integer(), v.minValue(1)),
  download: objectDownloadSchema
})
export type CloudLibraryDownload = v.InferOutput<typeof cloudLibraryDownloadSchema>

/** An upload of the file the editor builds for a library revision, before it is published. */
export const createLibraryUploadSchema = v.object({
  byteSize: v.pipe(
    v.number(),
    v.integer(),
    v.minValue(1),
    v.maxValue(CLOUD_PROTOCOL_MAX_UPLOAD_BYTES)
  ),
  checksum: checksumSchema,
  contentType: v.literal('application/json')
})
export type CreateLibraryUploadInput = v.InferOutput<typeof createLibraryUploadSchema>

/** Publishes a version of a document as a library, with the file its upload sent. */
export const publishLibrarySchema = v.object({
  uploadId: v.pipe(v.string(), v.uuid()),
  checksum: checksumSchema,
  multipart: v.optional(multipartCommitSchema),
  library: publishedLibrarySchema
})
export type PublishLibraryInput = v.InferOutput<typeof publishLibrarySchema>
