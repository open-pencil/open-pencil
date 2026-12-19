import * as v from 'valibot'

export const CLOUD_PROTOCOL_MAX_UPLOAD_BYTES = 1024 * 1024 * 1024

export const checksumSchema = v.pipe(v.string(), v.regex(/^[A-Za-z0-9+/]{43}=$/))

/** Whether a value is a SHA-256 checksum as the server names stored objects, base64 encoded. */
export function isCloudChecksum(value: string): boolean {
  return v.is(checksumSchema, value)
}

/** The most images one revision, or one request for image uploads, may name. */
export const CLOUD_MAX_DOCUMENT_IMAGES = 10_000

/**
 * The most a Cloud API request body may hold; a server refuses anything past it before reading
 * it. Files go to the object store, never through the API, so only lists grow large: a save's
 * images fit with room to spare, and a client commits image uploads, whose part lists can run
 * long, in batches under half of it.
 */
export const CLOUD_API_MAX_BODY_BYTES = 8 * 1024 * 1024

/**
 * An image's name inside a `.fig` file that Cloud stores apart from it: the SHA-1 Figma names it
 * by, or an older plain name. A client leaves images under other names inside the file.
 */
export const CLOUD_IMAGE_NAME_PATTERN = /^[A-Za-z0-9._-]{1,128}$/
const imageNameSchema = v.pipe(v.string(), v.regex(CLOUD_IMAGE_NAME_PATTERN))

export const objectDownloadSchema = v.object({
  url: v.pipe(v.string(), v.url()),
  method: v.literal('GET'),
  headers: v.record(v.string(), v.string()),
  expiresAt: v.string()
})

/** An image a stored revision uses, where to download it, and what to check it against. */
export const documentImageDownloadSchema = v.object({
  name: imageNameSchema,
  checksum: checksumSchema,
  byteSize: v.pipe(v.number(), v.integer(), v.minValue(1)),
  download: objectDownloadSchema
})
export type DocumentImageDownload = v.InferOutput<typeof documentImageDownloadSchema>

/** Where to download an image a document uses, found by its checksum. */
export const documentImageLinkSchema = v.object({
  checksum: checksumSchema,
  byteSize: v.pipe(v.number(), v.integer(), v.minValue(1)),
  download: objectDownloadSchema
})
export type DocumentImageLink = v.InferOutput<typeof documentImageLinkSchema>

/** The images a live room names, by checksum, that a peer needs links for. */
export const requestImageLinksSchema = v.object({
  checksums: v.pipe(v.array(checksumSchema), v.minLength(1), v.maxLength(CLOUD_MAX_DOCUMENT_IMAGES))
})
export type RequestImageLinksInput = v.InferOutput<typeof requestImageLinksSchema>

export const documentPermissionSchema = v.picklist(['view', 'edit'])
export type DocumentPermission = v.InferOutput<typeof documentPermissionSchema>

export const documentAccessSourceSchema = v.picklist(['owner', 'workspace', 'direct-grant'])
export type DocumentAccessSource = v.InferOutput<typeof documentAccessSourceSchema>

export const documentAccessSchema = v.object({
  permission: documentPermissionSchema,
  canManageSharing: v.boolean(),
  sources: v.array(documentAccessSourceSchema)
})
export type DocumentAccess = v.InferOutput<typeof documentAccessSchema>

/** What a document is: a Figma design or a FigJam board, which the file it stores says too. */
export const documentKindSchema = v.picklist(['design', 'board', 'slides'])
export type CloudDocumentKind = v.InferOutput<typeof documentKindSchema>

/** A library a document or version was published as: its ID and name. */
export const publishedLibraryNameSchema = v.object({
  libraryId: v.string(),
  name: v.string()
})
export type PublishedLibraryName = v.InferOutput<typeof publishedLibraryNameSchema>

/** A short label a credit or license shows, such as a project's or its author's name. */
const creditTextSchema = v.pipe(v.string(), v.trim(), v.nonEmpty(), v.maxLength(100))

/**
 * A license as an SPDX identifier or expression, such as `MIT` or `MIT OR Apache-2.0`, which a
 * page links to its text on spdx.org.
 */
export const documentLicenseSchema = v.pipe(
  creditTextSchema,
  v.regex(/^[A-Za-z0-9.+\-() ]+$/, 'A license is an SPDX identifier or expression')
)

/**
 * Where a license's text is on spdx.org, for a single identifier such as `MIT`; null for an
 * expression that combines several, which has no page of its own.
 */
export function spdxLicenseURL(license: string): string | null {
  return /^[A-Za-z0-9.+-]+$/.test(license) ? `https://spdx.org/licenses/${license}.html` : null
}

/** The most works a document credits. */
export const CLOUD_DOCUMENT_CREDITS_MAX = 20

/**
 * A work a document is made from, which every page that shows the document credits: what it is,
 * who made it, where it lives, and the license it is used under.
 */
export const documentCreditSchema = v.object({
  name: creditTextSchema,
  author: creditTextSchema,
  /** Only an HTTPS address, as pages link it. */
  url: v.pipe(
    v.string(),
    v.maxLength(500),
    v.url(),
    v.startsWith('https://', 'A credit links to an HTTPS address')
  ),
  license: documentLicenseSchema
})
export type DocumentCredit = v.InferOutput<typeof documentCreditSchema>

/** The works a document credits, in the order its pages list them. */
export const documentCreditsSchema = v.pipe(
  v.array(documentCreditSchema),
  v.maxLength(CLOUD_DOCUMENT_CREDITS_MAX)
)

/**
 * The license a document is shared under and the works it credits, as editors set them; servers
 * from before licenses say none.
 */
export const documentLicensingEntries = {
  license: v.optional(v.nullable(documentLicenseSchema), null),
  credits: v.optional(documentCreditsSchema, [])
}

export const documentSummarySchema = v.object({
  id: v.pipe(v.string(), v.uuid()),
  workspaceId: v.pipe(v.string(), v.uuid()),
  name: v.string(),
  /** What the file is, as its editors put it; servers from before descriptions list none. */
  description: v.optional(v.nullable(v.string()), null),
  ...documentLicensingEntries,
  /** A design unless said otherwise; servers from before boards list no kind. */
  kind: v.optional(documentKindSchema, 'design'),
  currentRevisionId: v.nullable(v.pipe(v.string(), v.uuid())),
  version: v.number(),
  createdAt: v.string(),
  updatedAt: v.string(),
  /**
   * The library the document was last published as, which its workspace lists; listings say, and
   * servers from before libraries say none.
   */
  library: v.optional(v.nullable(publishedLibraryNameSchema))
})
export type DocumentSummary = v.InferOutput<typeof documentSummarySchema>

/** A document someone granted the person directly, in a workspace they are not a member of. */
export const sharedDocumentSchema = v.object({
  ...documentSummarySchema.entries,
  workspaceName: v.string(),
  permission: documentPermissionSchema,
  sharedBy: v.nullable(v.object({ name: v.string() })),
  sharedAt: v.string()
})
export type SharedDocument = v.InferOutput<typeof sharedDocumentSchema>

/**
 * A document in Trash the person may restore: who deleted it and when, and when it goes for good.
 * `canPurge` says whether they may also delete it for good before then.
 */
export const trashedDocumentSchema = v.object({
  id: v.pipe(v.string(), v.uuid()),
  workspaceId: v.pipe(v.string(), v.uuid()),
  workspaceName: v.string(),
  name: v.string(),
  kind: v.optional(documentKindSchema, 'design'),
  deletedAt: v.string(),
  deletedBy: v.nullable(v.object({ name: v.string() })),
  purgeAt: v.string(),
  canPurge: v.boolean()
})
export type TrashedDocument = v.InferOutput<typeof trashedDocumentSchema>

export const trashSchema = v.object({ documents: v.array(trashedDocumentSchema) })

export const documentDownloadSchema = v.object({
  document: documentSummarySchema,
  revisionId: v.pipe(v.string(), v.uuid()),
  byteSize: v.pipe(v.number(), v.integer(), v.minValue(1)),
  checksum: checksumSchema,
  contentType: v.string(),
  download: objectDownloadSchema,
  /** The images the stored file leaves out, which a client puts back under their names. */
  images: v.pipe(v.array(documentImageDownloadSchema), v.maxLength(CLOUD_MAX_DOCUMENT_IMAGES)),
  /** The checksum of the cover the revision's save drew; null for none, or from older servers. */
  cover: v.optional(v.nullable(checksumSchema), null)
})
export type DocumentDownload = v.InferOutput<typeof documentDownloadSchema>

export const cloudActorSchema = v.object({
  userId: v.string(),
  email: v.pipe(v.string(), v.email()),
  name: v.string()
})
export type CloudActorContract = v.InferOutput<typeof cloudActorSchema>

export const cloudSessionSchema = v.object({ user: cloudActorSchema })
export type CloudSession = v.InferOutput<typeof cloudSessionSchema>

export const workspaceUsageSchema = v.object({
  bytesUsed: v.pipe(v.number(), v.integer(), v.minValue(0)),
  objectCount: v.pipe(v.number(), v.integer(), v.minValue(0)),
  documentCount: v.pipe(v.number(), v.integer(), v.minValue(0))
})
export type WorkspaceUsage = v.InferOutput<typeof workspaceUsageSchema>

export const CLOUD_DOCUMENT_NAME_MAX_LENGTH = 255

export const createDocumentSchema = v.object({
  id: v.optional(v.pipe(v.string(), v.uuid())),
  name: v.pipe(v.string(), v.trim(), v.minLength(1), v.maxLength(CLOUD_DOCUMENT_NAME_MAX_LENGTH)),
  /** A design unless said otherwise; older clients create only designs. */
  kind: v.optional(documentKindSchema, 'design')
})
export type CreateDocumentInput = v.InferOutput<typeof createDocumentSchema>
/** A new document as a client sends it, which may leave out its kind to make a design. */
export type CreateDocumentRequest = v.InferInput<typeof createDocumentSchema>

/** The longest description a document keeps: a few sentences, as a search result shows. */
export const CLOUD_DOCUMENT_DESCRIPTION_MAX_LENGTH = 500

/**
 * The size of the cover a save draws of its file for the community gallery and link previews: the
 * 2:1 shape a large link card shows, wide enough to stay sharp on a high-density screen.
 */
export const CLOUD_COVER_SIZE = { width: 1920, height: 960 } as const

/**
 * The most bytes a cover may take: a cover at `CLOUD_COVER_SIZE` encodes well under it, and the
 * gallery reads each one whole to serve it to anyone.
 */
export const CLOUD_COVER_MAX_BYTES = 8 * 1024 * 1024

/**
 * What an editor may change about a document besides its file: its description, its license, and
 * the works it credits, each left as it is when the request leaves it out, and cleared with null
 * or an empty list.
 */
export const updateDocumentSchema = v.object({
  description: v.optional(
    v.nullable(v.pipe(v.string(), v.trim(), v.maxLength(CLOUD_DOCUMENT_DESCRIPTION_MAX_LENGTH)))
  ),
  license: v.optional(v.nullable(documentLicenseSchema)),
  credits: v.optional(documentCreditsSchema)
})
export type UpdateDocumentInput = v.InferOutput<typeof updateDocumentSchema>

export const createUploadSchema = v.object({
  baseRevisionId: v.nullable(v.pipe(v.string(), v.uuid())),
  byteSize: v.pipe(
    v.number(),
    v.integer(),
    v.minValue(1),
    v.maxValue(CLOUD_PROTOCOL_MAX_UPLOAD_BYTES)
  ),
  checksum: checksumSchema,
  contentType: v.literal('application/octet-stream')
})
export type CreateUploadInput = v.InferOutput<typeof createUploadSchema>

const imageSizeSchema = v.pipe(
  v.number(),
  v.integer(),
  v.minValue(1),
  v.maxValue(CLOUD_PROTOCOL_MAX_UPLOAD_BYTES)
)

/** Where a client puts an object: one presigned PUT, or the parts of a multipart upload. */
export const objectUploadSchema = v.variant('kind', [
  v.object({
    kind: v.literal('single'),
    url: v.pipe(v.string(), v.url()),
    method: v.literal('PUT'),
    headers: v.record(v.string(), v.string()),
    expiresAt: v.string()
  }),
  v.object({
    kind: v.literal('multipart'),
    uploadId: v.string(),
    partSize: v.pipe(v.number(), v.integer(), v.minValue(1)),
    parts: v.array(
      v.object({
        partNumber: v.pipe(v.number(), v.integer(), v.minValue(1)),
        url: v.pipe(v.string(), v.url()),
        method: v.literal('PUT'),
        headers: v.record(v.string(), v.string())
      })
    ),
    expiresAt: v.string()
  })
])
export type ObjectUploadTarget = v.InferOutput<typeof objectUploadSchema>

/** An upload the server offers for an image the workspace lacks. */
export const imageUploadOfferSchema = v.object({
  checksum: checksumSchema,
  uploadId: v.pipe(v.string(), v.uuid()),
  upload: objectUploadSchema
})
export type ImageUploadOffer = v.InferOutput<typeof imageUploadOfferSchema>

/** The images a save will refer to; the server answers with uploads for those it lacks. */
export const requestImageUploadsSchema = v.object({
  images: v.pipe(
    v.array(v.object({ checksum: checksumSchema, byteSize: imageSizeSchema })),
    v.minLength(1),
    v.maxLength(CLOUD_MAX_DOCUMENT_IMAGES)
  )
})
export type RequestImageUploadsInput = v.InferOutput<typeof requestImageUploadsSchema>

export const completedUploadPartSchema = v.object({
  partNumber: v.pipe(v.number(), v.integer(), v.minValue(1), v.maxValue(10_000)),
  etag: v.pipe(v.string(), v.minLength(1), v.maxLength(255))
})

/** The parts of a multipart upload, which its commit names. */
export const multipartCommitSchema = v.object({
  uploadId: v.pipe(v.string(), v.minLength(1)),
  parts: v.pipe(v.array(completedUploadPartSchema), v.minLength(1), v.maxLength(10_000))
})

/**
 * A layer that has a status, as the editor that saved a document reports it. The server compares
 * the list a save reports with the previous save's to tell which statuses changed.
 */
export const savedLayerStatusSchema = v.object({
  id: v.pipe(v.string(), v.minLength(1), v.maxLength(64)),
  name: v.pipe(v.string(), v.maxLength(500)),
  status: v.object({
    id: v.pipe(v.string(), v.minLength(1), v.maxLength(64)),
    name: v.pipe(v.string(), v.maxLength(200))
  })
})
export type SavedLayerStatus = v.InferOutput<typeof savedLayerStatusSchema>

/** The most layers with a status one save reports; an editor with more reports none. */
export const MAX_SAVED_LAYER_STATUSES = 1000

export const savedLayerStatusesSchema = v.pipe(
  v.array(savedLayerStatusSchema),
  v.maxLength(MAX_SAVED_LAYER_STATUSES)
)

export const commitUploadSchema = v.object({
  checksum: checksumSchema,
  /** The document title captured with this revision; omitted by older clients. */
  name: v.optional(createDocumentSchema.entries.name),
  /** What the uploaded file is, which the document takes; omitted by older clients. */
  kind: v.optional(documentKindSchema),
  multipart: v.optional(multipartCommitSchema),
  /**
   * The revision's cover, a PNG of at most `CLOUD_COVER_SIZE` stored in the workspace as its images
   * are; omitted when the save drew none.
   */
  cover: v.optional(checksumSchema),
  /** The images the uploaded file leaves out, each stored in the workspace or uploaded before. */
  images: v.optional(
    v.pipe(
      v.array(v.object({ name: imageNameSchema, checksum: checksumSchema })),
      v.maxLength(CLOUD_MAX_DOCUMENT_IMAGES)
    ),
    []
  ),
  /**
   * The layers with a status in the uploaded file, which the server compares with the previous
   * save's to tell webhooks which statuses changed; omitted by older clients, and by an editor
   * with more than `MAX_SAVED_LAYER_STATUSES`, which says nothing about this save's statuses.
   */
  statuses: v.optional(savedLayerStatusesSchema)
})
export type CommitUploadInput = v.InferOutput<typeof commitUploadSchema>

/** The image uploads a save asked for, committed together once their bytes are in place. */
export const commitImageUploadsSchema = v.object({
  uploads: v.pipe(
    v.array(
      v.object({
        uploadId: v.pipe(v.string(), v.uuid()),
        checksum: checksumSchema,
        multipart: commitUploadSchema.entries.multipart
      })
    ),
    v.minLength(1),
    v.maxLength(CLOUD_MAX_DOCUMENT_IMAGES)
  )
})
export type CommitImageUploadsInput = v.InferOutput<typeof commitImageUploadsSchema>
/** A commit as a client sends it, which may leave out the images a whole file holds itself. */
export type CommitUploadRequest = v.InferInput<typeof commitUploadSchema>

export function parseCreateDocument(input: unknown): CreateDocumentInput {
  return v.parse(createDocumentSchema, input)
}

export function parseCreateUpload(input: unknown): CreateUploadInput {
  return v.parse(createUploadSchema, input)
}

export function parseRequestImageUploads(input: unknown): RequestImageUploadsInput {
  return v.parse(requestImageUploadsSchema, input)
}

export function parseCommitImageUploads(input: unknown): CommitImageUploadsInput {
  return v.parse(commitImageUploadsSchema, input)
}

export function parseRequestImageLinks(input: unknown): RequestImageLinksInput {
  return v.parse(requestImageLinksSchema, input)
}

export function parseCommitUpload(input: unknown): CommitUploadInput {
  return v.parse(commitUploadSchema, input)
}
