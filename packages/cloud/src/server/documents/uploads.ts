import type {
  CloudDocumentKind,
  CommitImageUploadsInput,
  CommitUploadInput,
  SavedLayerStatus,
  CreateUploadInput,
  DocumentSummary,
  ImageUploadOffer,
  RequestImageUploadsInput
} from '#cloud/contract'
import type { CloudDatabase } from '#cloud/server/db'
import { canEditDocument, resolveDocumentAccess } from '#cloud/server/documents/access'
import {
  DocumentConflictError,
  DocumentForbiddenError,
  DocumentNotFoundError,
  UploadInvalidError
} from '#cloud/server/documents/errors'
import type { DocumentImages } from '#cloud/server/documents/images'
import { writableDocument } from '#cloud/server/documents/limits'
import { findDocument } from '#cloud/server/documents/repository'
import type { DocumentServiceOptions } from '#cloud/server/documents/service'
import type { CreateDocumentUploadResult } from '#cloud/server/documents/types'
import { announceVersions, recordCheckpoint } from '#cloud/server/documents/versions/checkpoint'
import type { ObjectStore, StoredObject } from '#cloud/server/objects'
import { storageLimitReached } from '#cloud/server/policy/storage'
import { StorageQuotaExceededError, type StorageQuotaService } from '#cloud/server/quota'
import { recordSave } from '#cloud/server/usage/activity'
import { noWebhooks } from '#cloud/server/webhooks/record'
import { layerStatusChanges } from '#cloud/server/webhooks/statuses'
import { isUndefined, limitAsync, omitBy, uniq, uniqBy } from 'es-toolkit'
import type { Kysely, Transaction } from 'kysely'

const UPLOAD_LIFETIME_MS = 15 * 60 * 1000
/** How many of a save's images are checked and landed at once. */
const IMAGE_COMMIT_CONCURRENCY = 8

/** Whether the stored object is the file the upload declared, which the commit names again. */
function matchesUpload(
  stored: { checksum: string; byteSize: number; contentType: string },
  upload: { checksum: string; byteSize: number | string | bigint; contentType: string }
): boolean {
  return (
    stored.checksum === upload.checksum &&
    stored.byteSize === Number(upload.byteSize) &&
    stored.contentType === upload.contentType
  )
}

/**
 * Saving a document: uploads of a new revision and of the images it names, reserved against the
 * workspace's storage, then committed once the store holds what each declared, landing the
 * revision as the document's current one.
 */
export function createDocumentUploads(
  database: Kysely<CloudDatabase>,
  objects: ObjectStore,
  {
    quota,
    images,
    options
  }: {
    quota: StorageQuotaService
    images: DocumentImages
    options: Pick<
      DocumentServiceOptions,
      'policy' | 'technicalMaximumUploadBytes' | 'onVersionsChanged' | 'webhooks'
    >
  }
) {
  const webhooks = options.webhooks ?? noWebhooks

  /**
   * Refuses to land an upload once its document's owner holds their whole storage allowance, as
   * when their plan shrank after the upload was offered; an upload already landed is not landed
   * again, so retrying one stays as it was.
   */
  async function refuseAtStorageLimit(documentId: string): Promise<void> {
    if (await storageLimitReached(database, options.policy, { documentId })) {
      throw new StorageQuotaExceededError('The owner holds their whole storage allowance')
    }
  }

  /**
   * Tells the workspace's webhooks what a save changed: its title, its content, which they hear
   * of once per burst of saves, and the statuses of its layers. A document's first save with a
   * list compares it with no statuses, unless it had saves before, whose statuses nobody listed:
   * that list only sets where the next save starts from.
   */
  async function recordSaveEvents(
    transaction: Transaction<CloudDatabase>,
    save: {
      userId: string
      workspaceId: string
      revisionId: string
      before: {
        currentRevisionId: string | null
        name: string
        statuses: SavedLayerStatus[] | null
      }
      after: { id: string; name: string; kind: CloudDocumentKind }
      statuses: CommitUploadInput['statuses']
    }
  ): Promise<void> {
    const document = webhooks.document(save.after)
    const actor = { userId: save.userId }
    const { workspaceId } = save
    if (save.after.name !== save.before.name) {
      await webhooks.record(transaction, {
        workspaceId,
        type: 'document.renamed',
        actor,
        data: { document, previousName: save.before.name }
      })
    }
    await webhooks.record(transaction, {
      workspaceId,
      type: 'document.changed',
      actor,
      data: { document, revision: { id: save.revisionId, savedAt: new Date().toISOString() } }
    })
    if (!save.statuses) return
    const previous = save.before.statuses ?? (save.before.currentRevisionId ? null : [])
    if (!previous) return
    const layers = layerStatusChanges(previous, save.statuses)
    if (layers.length === 0) return
    await webhooks.record(transaction, {
      workspaceId,
      type: 'status.changed',
      actor,
      data: { document, revision: { id: save.revisionId }, layers }
    })
  }

  /**
   * Makes a committed upload the document's current revision, unless it already was, and records
   * the checkpoint the save adds, if any. Whether the history gained one.
   */
  async function landRevision(
    transaction: Transaction<CloudDatabase>,
    {
      userId,
      uploadId,
      upload,
      stored,
      revisionId,
      storageObjectId,
      images: revisionImages,
      cover,
      name,
      kind,
      statuses
    }: {
      userId: string
      uploadId: string
      upload: {
        documentId: string
        workspaceId: string
        baseRevisionId: string | null
        objectKey: string
      }
      stored: { checksum: string; byteSize: number; contentType: string }
      revisionId: string
      storageObjectId: string
      images: CommitUploadInput['images']
      cover: CommitUploadInput['cover']
      name: CommitUploadInput['name']
      kind: CommitUploadInput['kind']
      statuses: CommitUploadInput['statuses']
    }
  ): Promise<boolean> {
    const lockedUpload = await transaction
      .selectFrom('upload')
      .select('status')
      .where('id', '=', uploadId)
      .forUpdate()
      .executeTakeFirstOrThrow()
    if (lockedUpload.status === 'committed') return false
    if (lockedUpload.status !== 'finalizing') throw new UploadInvalidError()
    const document = await transaction
      .selectFrom('document')
      .select(['currentRevisionId', 'name', 'kind', 'statuses'])
      .where('id', '=', upload.documentId)
      .forUpdate()
      .executeTakeFirstOrThrow()
    if (document.currentRevisionId !== upload.baseRevisionId) {
      throw new DocumentConflictError()
    }
    await transaction
      .insertInto('storageObject')
      .values({
        id: storageObjectId,
        objectKey: upload.objectKey,
        checksum: stored.checksum,
        byteSize: stored.byteSize,
        contentType: stored.contentType
      })
      .execute()
    await transaction
      .insertInto('documentRevision')
      .values({
        id: revisionId,
        documentId: upload.documentId,
        parentRevisionId: upload.baseRevisionId,
        storageObjectId,
        coverChecksum: cover ?? null,
        createdBy: userId
      })
      .execute()
    await recordSave(transaction, userId)
    if (
      cover &&
      !(await images.holdCoverInTransaction(transaction, {
        workspaceId: upload.workspaceId,
        checksum: cover
      }))
    ) {
      throw new UploadInvalidError()
    }
    const attached = await images.attachInTransaction(transaction, {
      workspaceId: upload.workspaceId,
      revisionId,
      images: revisionImages
    })
    if (!attached) throw new UploadInvalidError()
    await transaction
      .updateTable('document')
      .set({
        // A revision may also retitle its document, or say the file it holds is a board.
        ...omitBy({ name, kind }, isUndefined),
        // A save that lists no statuses, as an older editor's, leaves the last list to compare with.
        ...(statuses ? { statuses: JSON.stringify(statuses) } : {}),
        currentRevisionId: revisionId,
        version: (expression) => expression('version', '+', 1)
      })
      .where('id', '=', upload.documentId)
      .execute()
    await recordSaveEvents(transaction, {
      userId,
      workspaceId: upload.workspaceId,
      revisionId,
      before: document,
      after: { id: upload.documentId, name: name ?? document.name, kind: kind ?? document.kind },
      statuses
    })
    const checkpointed = await recordCheckpoint(transaction, {
      documentId: upload.documentId,
      previousRevisionId: document.currentRevisionId,
      revisionId,
      userId,
      now: new Date()
    })
    await transaction
      .updateTable('upload')
      .set({ status: 'committed', finalizationStartedAt: null })
      .where('id', '=', uploadId)
      .execute()
    await quota.commitInTransaction(transaction, uploadId)
    return checkpointed
  }

  /** What committing an upload reads of it and its document. */
  function selectUploads() {
    return database
      .selectFrom('upload')
      .innerJoin('document', 'document.id', 'upload.documentId')
      .select([
        'upload.id',
        'upload.documentId',
        'upload.kind',
        'document.workspaceId',
        'upload.baseRevisionId',
        'upload.objectKey',
        'upload.checksum',
        'upload.byteSize',
        'upload.contentType',
        'upload.multipartUploadId',
        'upload.status',
        'upload.expiresAt'
      ])
  }
  type UploadRow = Awaited<ReturnType<ReturnType<typeof selectUploads>['executeTakeFirstOrThrow']>>

  /**
   * Claims a pending upload, completes it when it came in parts, checks the store holds the file
   * it declared, and lands it with `land`. An upload that fails goes back to pending, so its
   * commit can be tried again.
   */
  async function finalizeUpload<T>(
    upload: UploadRow,
    multipart: CommitUploadInput['multipart'],
    land: (stored: StoredObject) => Promise<T>
  ): Promise<T> {
    if (upload.status !== 'pending' || new Date(upload.expiresAt).getTime() <= Date.now()) {
      throw new UploadInvalidError()
    }
    const claimed = await database
      .updateTable('upload')
      .set({ status: 'finalizing', finalizationStartedAt: new Date() })
      .where('id', '=', upload.id)
      .where('status', '=', 'pending')
      .returning('id')
      .executeTakeFirst()
    if (!claimed) throw new UploadInvalidError()
    try {
      if (multipart) {
        if (
          !objects.capabilities.multipartUpload ||
          multipart.uploadId !== upload.multipartUploadId
        ) {
          throw new UploadInvalidError()
        }
        await objects.completeUpload({
          key: upload.objectKey,
          uploadId: multipart.uploadId,
          parts: multipart.parts
        })
      }
      const stored = await objects.head(upload.objectKey)
      if (!stored || !matchesUpload(stored, upload)) throw new UploadInvalidError()
      return await land(stored)
    } catch (error) {
      await database
        .updateTable('upload')
        .set({ status: 'pending', finalizationStartedAt: null })
        .where('id', '=', upload.id)
        .where('status', '=', 'finalizing')
        .execute()
      throw error
    }
  }

  function landImage(upload: UploadRow, stored: StoredObject): Promise<void> {
    return database.transaction().execute((transaction) =>
      images.landInTransaction(transaction, {
        uploadId: upload.id,
        workspaceId: upload.workspaceId,
        objectKey: upload.objectKey,
        stored
      })
    )
  }

  /**
   * An upload this person made, of a document they may still edit, which a commit names with the
   * checksum it declared.
   */
  async function ownUpload(userId: string, uploadId: string, checksum: string): Promise<UploadRow> {
    const upload = await selectUploads()
      .where('upload.id', '=', uploadId)
      .where('upload.createdBy', '=', userId)
      .executeTakeFirst()
    if (!upload) throw new DocumentNotFoundError()
    const access = await resolveDocumentAccess(database, userId, upload.documentId)
    if (!access) throw new DocumentNotFoundError()
    if (!canEditDocument(access)) throw new DocumentForbiddenError()
    if (checksum !== upload.checksum) throw new UploadInvalidError()
    return upload
  }

  async function commitUpload(
    userId: string,
    uploadId: string,
    input: CommitUploadInput
  ): Promise<DocumentSummary> {
    const upload = await ownUpload(userId, uploadId, input.checksum)
    if (upload.status !== 'committed') {
      await refuseAtStorageLimit(upload.documentId)
      if (input.cover && !(await images.isCover(upload.workspaceId, input.cover))) {
        throw new UploadInvalidError()
      }
      const checkpointed =
        upload.kind === 'image'
          ? await finalizeUpload(upload, input.multipart, (stored) =>
              landImage(upload, stored).then(() => false)
            )
          : await finalizeUpload(upload, input.multipart, (stored) =>
              database.transaction().execute((transaction) =>
                landRevision(transaction, {
                  userId,
                  uploadId,
                  upload,
                  stored,
                  revisionId: crypto.randomUUID(),
                  storageObjectId: crypto.randomUUID(),
                  images: input.images,
                  cover: input.cover,
                  name: input.name,
                  kind: input.kind,
                  statuses: input.statuses
                })
              )
            )
      if (checkpointed) announceVersions(options.onVersionsChanged, upload.documentId)
    }
    const document = await findDocument(database, userId, upload.documentId)
    if (!document) throw new DocumentNotFoundError()
    return document
  }

  /**
   * Reserves the workspace's storage for an upload of one kind to the document and asks the store
   * where to send it, under the key `key` gives the upload.
   */
  async function offerUpload(
    userId: string,
    {
      documentId,
      workspaceId,
      kind,
      baseRevisionId,
      key,
      maximumStorageBytes
    }: {
      documentId: string
      workspaceId: string
      kind: 'revision' | 'library'
      baseRevisionId: string | null
      key: (uploadId: string) => string
      maximumStorageBytes: number | null
    },
    input: { byteSize: number; checksum: string; contentType: string }
  ): Promise<CreateDocumentUploadResult> {
    const uploadId = crypto.randomUUID()
    const objectKey = key(uploadId)
    const expiresAt = new Date(Date.now() + UPLOAD_LIFETIME_MS)
    await database.transaction().execute(async (transaction) => {
      await transaction
        .insertInto('upload')
        .values({
          id: uploadId,
          documentId,
          kind,
          baseRevisionId,
          objectKey,
          checksum: input.checksum,
          byteSize: input.byteSize,
          contentType: input.contentType,
          multipartUploadId: null,
          status: 'pending',
          finalizationStartedAt: null,
          createdBy: userId,
          expiresAt
        })
        .execute()
      await quota.reserveInTransaction(transaction, {
        workspaceId,
        uploads: [{ uploadId, bytes: input.byteSize }],
        expiresAt,
        maximumBytes: maximumStorageBytes
      })
    })
    let objectUpload
    try {
      objectUpload = await objects.createUpload({
        key: objectKey,
        byteSize: input.byteSize,
        checksum: input.checksum,
        contentType: input.contentType,
        expiresAt
      })
    } catch (error) {
      await quota.release(uploadId)
      await database
        .updateTable('upload')
        .set({ status: 'abandoned' })
        .where('id', '=', uploadId)
        .execute()
      throw error
    }
    if (objectUpload.kind === 'multipart') {
      await database
        .updateTable('upload')
        .set({ multipartUploadId: objectUpload.uploadId })
        .where('id', '=', uploadId)
        .execute()
    }
    return { id: uploadId, upload: objectUpload }
  }

  return {
    async createUpload(
      userId: string,
      documentId: string,
      input: CreateUploadInput
    ): Promise<CreateDocumentUploadResult> {
      const { document, maximumFileBytes, maximumStorageBytes } = await writableDocument(
        database,
        options,
        userId,
        documentId
      )
      if (document.currentRevisionId !== input.baseRevisionId) throw new DocumentConflictError()
      if (input.byteSize > maximumFileBytes) throw new UploadInvalidError()
      return offerUpload(
        userId,
        {
          documentId,
          workspaceId: document.workspaceId,
          kind: 'revision',
          baseRevisionId: input.baseRevisionId,
          key: (uploadId) =>
            `documents/${document.workspaceId}/${documentId}/uploads/${uploadId}.fig`,
          maximumStorageBytes
        },
        input
      )
    },

    /** What uploads of other kinds, such as a library's file, build on. */
    objectUploads: { offerUpload, ownUpload, finalizeUpload, refuseAtStorageLimit },

    /** Uploads for the images a save of the document will name that its workspace lacks. */
    async requestImageUploads(
      userId: string,
      documentId: string,
      input: RequestImageUploadsInput
    ): Promise<{ uploads: ImageUploadOffer[] }> {
      const { document, maximumFileBytes, maximumStorageBytes } = await writableDocument(
        database,
        options,
        userId,
        documentId
      )
      if (input.images.some((image) => image.byteSize > maximumFileBytes)) {
        throw new UploadInvalidError()
      }
      return {
        uploads: await images.requestUploads({
          userId,
          documentId,
          workspaceId: document.workspaceId,
          images: input.images,
          expiresAt: new Date(Date.now() + UPLOAD_LIFETIME_MS),
          maximumBytes: maximumStorageBytes
        })
      }
    },
    commitUpload,

    /**
     * Commits the image uploads a save asked for in one request, however many there are: each
     * must be an image upload this person made for the document.
     */
    async commitImageUploads(
      userId: string,
      documentId: string,
      uploads: CommitImageUploadsInput['uploads']
    ): Promise<void> {
      const access = await resolveDocumentAccess(database, userId, documentId)
      if (!access) throw new DocumentNotFoundError()
      if (!canEditDocument(access)) throw new DocumentForbiddenError()
      const ids = uniq(uploads.map((upload) => upload.uploadId))
      const rows = new Map(
        (
          await selectUploads()
            .where('upload.id', 'in', ids)
            .where('upload.documentId', '=', documentId)
            .where('upload.createdBy', '=', userId)
            .execute()
        ).map((row) => [row.id, row])
      )
      if (rows.size !== ids.length || [...rows.values()].some((row) => row.kind !== 'image')) {
        throw new UploadInvalidError()
      }
      for (const commit of uploads) {
        if (rows.get(commit.uploadId)?.checksum !== commit.checksum) throw new UploadInvalidError()
      }
      if ([...rows.values()].some((row) => row.status !== 'committed')) {
        await refuseAtStorageLimit(documentId)
      }
      // Each image is its own object, so a few are checked and landed at once, each once however
      // often the request names it.
      const land = limitAsync(
        (upload: UploadRow, multipart: CommitUploadInput['multipart']) =>
          finalizeUpload(upload, multipart, (stored) => landImage(upload, stored)),
        IMAGE_COMMIT_CONCURRENCY
      )
      await Promise.all(
        uniqBy(uploads, (commit) => commit.uploadId).map(async (commit) => {
          const upload = rows.get(commit.uploadId)
          if (!upload) throw new UploadInvalidError()
          if (upload.status !== 'committed') await land(upload, commit.multipart)
        })
      )
    }
  }
}
