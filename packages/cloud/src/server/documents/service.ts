import type {
  CreateDocumentInput,
  DocumentDownload,
  DocumentSummary,
  SharedDocument,
  UpdateDocumentInput
} from '#cloud/contract'
import { workspaceRoleCan } from '#cloud/server/auth/access-control'
import { createUploadCleanupService } from '#cloud/server/cleanup'
import type { CloudDatabase, DocumentUpdate } from '#cloud/server/db'
import {
  canDeleteDocument,
  canEditDocument,
  resolveDocumentAccess
} from '#cloud/server/documents/access'
import {
  DocumentForbiddenError,
  DocumentInTrashError,
  DocumentNotFoundError
} from '#cloud/server/documents/errors'
import {
  createDocumentImages,
  currentImageUsage,
  DOWNLOAD_LIFETIME_MS,
  documentImageLinks,
  revisionImageDownloads
} from '#cloud/server/documents/images'
import { createDocumentLibraries } from '#cloud/server/documents/libraries/service'
import {
  findDocument,
  insertDocument,
  listDocuments,
  listSharedDocuments,
  workspaceRole
} from '#cloud/server/documents/repository'
import {
  documentSummary,
  getDocumentSummaryRow,
  getRetainedDocumentSummaryRow
} from '#cloud/server/documents/summary'
import {
  createDocumentTrash,
  DEFAULT_TRASH_OPTIONS,
  type DocumentTrashOptions
} from '#cloud/server/documents/trash'
import { createDocumentUploads } from '#cloud/server/documents/uploads'
import type { CloudErrorReporter } from '#cloud/server/errors'
import type { ObjectStore } from '#cloud/server/objects'
import type { CloudPolicy } from '#cloud/server/policy/policy'
import { storageLimitReached } from '#cloud/server/policy/storage'
import { createStorageQuotaService, StorageQuotaExceededError } from '#cloud/server/quota'
import { noWebhooks, type WebhookRecorder } from '#cloud/server/webhooks/record'
import { isEmptyObject } from 'es-toolkit'
import type { Kysely } from 'kysely'

export type DocumentServiceOptions = {
  policy?: CloudPolicy
  technicalMaximumUploadBytes?: number
  /** Called once a save adds a checkpoint to the document's history. */
  onVersionsChanged?: (documentId: string) => void
  /** How long Trash keeps documents, the grace of one deleted forever, and the cleanup lease. */
  trash?: DocumentTrashOptions
  /** Where cleanup the service runs itself, such as of expired uploads, reports a failure. */
  reportError?: CloudErrorReporter
  /** Tells the workspace's webhooks about documents created, saved, trashed, and restored. */
  webhooks?: WebhookRecorder
}

/**
 * Whether a document already holds the id a create asks for and lives in its workspace, so the
 * create returns it. One in Trash there, disabled, or in another workspace refuses the create.
 */
async function holdsDocumentId(
  database: Kysely<CloudDatabase>,
  workspaceId: string,
  documentId: string
): Promise<boolean> {
  const taken = await database
    .selectFrom('document')
    .select(['workspaceId', 'deletedAt', 'disabledAt'])
    .where('id', '=', documentId)
    .executeTakeFirst()
  if (!taken) return false
  if (taken.workspaceId !== workspaceId || taken.disabledAt) throw new DocumentForbiddenError()
  if (taken.deletedAt) throw new DocumentInTrashError()
  return true
}

/**
 * The columns an update sets: only those the request sends, with an empty description or list
 * stored as none. Credits are sent as JSON text, which the column parses.
 */
function documentChanges(input: UpdateDocumentInput): DocumentUpdate {
  const changes: DocumentUpdate = {}
  if (input.description !== undefined) changes.description = input.description || null
  if (input.license !== undefined) changes.license = input.license
  if (input.credits !== undefined) {
    changes.credits = input.credits.length > 0 ? JSON.stringify(input.credits) : null
  }
  return changes
}

export function createDocumentService(
  database: Kysely<CloudDatabase>,
  objects: ObjectStore,
  options: DocumentServiceOptions = {}
) {
  const cleanup = createUploadCleanupService(database, objects, options.reportError)
  const quota = createStorageQuotaService(database)
  const images = createDocumentImages(database, objects, quota)
  const webhooks = options.webhooks ?? noWebhooks
  const trash = createDocumentTrash(database, objects, {
    ...(options.trash ?? DEFAULT_TRASH_OPTIONS),
    webhooks
  })
  const { objectUploads, ...uploads } = createDocumentUploads(database, objects, {
    quota,
    images,
    options
  })
  const libraries = createDocumentLibraries(database, objects, {
    uploads: objectUploads,
    quota,
    options
  })
  /** Links for images a live room names, by checksum. */
  async function imageLinksOf(documentId: string, checksums: string[]) {
    const expiresAt = new Date(Date.now() + DOWNLOAD_LIFETIME_MS)
    return {
      images: await documentImageLinks(database, objects, { documentId, checksums, expiresAt })
    }
  }

  async function createDownload(
    documentId: string,
    lookup: typeof getDocumentSummaryRow = getDocumentSummaryRow
  ): Promise<DocumentDownload> {
    const row = await lookup(database, documentId)
    if (!row?.currentRevisionId) throw new DocumentNotFoundError()
    const document: DocumentSummary = documentSummary(row)
    const revision = await database
      .selectFrom('documentRevision')
      .innerJoin('storageObject', 'storageObject.id', 'documentRevision.storageObjectId')
      .select([
        'documentRevision.id as revisionId',
        'storageObject.objectKey',
        'storageObject.byteSize',
        'storageObject.checksum',
        'storageObject.contentType',
        'documentRevision.coverChecksum'
      ])
      .where('documentRevision.id', '=', document.currentRevisionId)
      .where('documentRevision.documentId', '=', documentId)
      .executeTakeFirst()
    if (!revision) throw new DocumentNotFoundError()
    const expiresAt = new Date(Date.now() + DOWNLOAD_LIFETIME_MS)
    return {
      document,
      revisionId: revision.revisionId,
      byteSize: Number(revision.byteSize),
      checksum: revision.checksum,
      contentType: revision.contentType,
      download: await objects.createDownload({ key: revision.objectKey, expiresAt }),
      images: await revisionImageDownloads(database, objects, revision.revisionId, expiresAt),
      cover: revision.coverChecksum
    }
  }

  return {
    libraries,
    async cleanupExpiredUploads(now = new Date()): Promise<number> {
      const result = await cleanup.cleanupExpiredUploads({
        batchSize: 100,
        leaseDurationMs: 5 * 60 * 1000,
        now
      })
      if (result.failed > 0) throw new Error('One or more expired uploads could not be cleaned')
      return result.cleaned
    },

    list(userId: string, workspaceId: string): Promise<DocumentSummary[] | undefined> {
      return listDocuments(database, userId, workspaceId)
    },

    listShared(userId: string): Promise<SharedDocument[]> {
      return listSharedDocuments(database, userId)
    },

    /** Trash: list what the person may restore, restore it, or delete it for good. */
    trash,

    async usage(userId: string, workspaceId: string) {
      const role = await workspaceRole(database, userId, workspaceId)
      if (!role) throw new DocumentNotFoundError()
      const result = await database
        .selectFrom('document')
        .leftJoin('documentRevision', 'documentRevision.id', 'document.currentRevisionId')
        .leftJoin('storageObject', 'storageObject.id', 'documentRevision.storageObjectId')
        .select((expression) => [
          expression.fn.count('document.id').as('documentCount'),
          expression.fn.count('storageObject.id').as('objectCount'),
          expression.fn
            .coalesce(expression.fn.sum('storageObject.byteSize'), expression.val(0))
            .as('bytesUsed')
        ])
        .where('document.workspaceId', '=', workspaceId)
        .where('document.deletedAt', 'is', null)
        .executeTakeFirstOrThrow()
      const shared = await currentImageUsage(database, workspaceId)
      return {
        bytesUsed: Number(result.bytesUsed) + shared.bytesUsed,
        objectCount: Number(result.objectCount) + shared.objectCount,
        documentCount: Number(result.documentCount)
      }
    },

    async access(userId: string, documentId: string) {
      const access = await resolveDocumentAccess(database, userId, documentId)
      if (!access) throw new DocumentNotFoundError()
      return access
    },

    async downloadShared(documentId: string): Promise<DocumentDownload> {
      return createDownload(documentId)
    },

    /**
     * A document as it is now for a deployment administrator, taken down or in Trash included,
     * to look at what was reported or blocked; the caller checks the administrator.
     */
    async downloadRetained(documentId: string): Promise<DocumentDownload> {
      return createDownload(documentId, getRetainedDocumentSummaryRow)
    },

    /** Links for images a live room names, for someone who may view the document. */
    async imageLinks(userId: string, documentId: string, checksums: string[]) {
      const access = await resolveDocumentAccess(database, userId, documentId)
      if (!access) throw new DocumentNotFoundError()
      return imageLinksOf(documentId, checksums)
    },

    /** Links for images a live room names, for a guest a share already let in. */
    imageLinksShared(documentId: string, checksums: string[]) {
      return imageLinksOf(documentId, checksums)
    },

    /**
     * What a document is, without its file: also for one created through the API and not yet
     * saved by an editor, which has no revision to download.
     */
    async summary(userId: string, documentId: string): Promise<DocumentSummary> {
      const access = await resolveDocumentAccess(database, userId, documentId)
      const row = access ? await getDocumentSummaryRow(database, documentId) : null
      if (!row) throw new DocumentNotFoundError()
      return documentSummary(row)
    },

    async download(userId: string, documentId: string): Promise<DocumentDownload> {
      const access = await resolveDocumentAccess(database, userId, documentId)
      if (!access) throw new DocumentNotFoundError()
      return createDownload(documentId)
    },

    /**
     * Sets what an editor may change besides the file. It is not an edit of the document's
     * contents, so its last change and version stay as they were.
     */
    async update(userId: string, documentId: string, input: UpdateDocumentInput): Promise<void> {
      const access = await resolveDocumentAccess(database, userId, documentId)
      if (!access) throw new DocumentNotFoundError()
      if (!canEditDocument(access)) throw new DocumentForbiddenError()
      const changes = documentChanges(input)
      if (isEmptyObject(changes)) return
      await database
        .updateTable('document')
        .set(changes)
        .where('id', '=', documentId)
        .where('deletedAt', 'is', null)
        .execute()
    },

    async remove(userId: string, documentId: string): Promise<void> {
      const access = await resolveDocumentAccess(database, userId, documentId)
      if (!access) throw new DocumentNotFoundError()
      if (!canEditDocument(access) || !(await canDeleteDocument(database, userId, documentId))) {
        throw new DocumentForbiddenError()
      }
      await database.transaction().execute(async (transaction) => {
        const trashed = await transaction
          .updateTable('document')
          .set({ deletedAt: new Date(), deletedBy: userId })
          .where('id', '=', documentId)
          .where('deletedAt', 'is', null)
          .returning(['id', 'workspaceId', 'name', 'kind'])
          .executeTakeFirst()
        if (!trashed) return
        await webhooks.record(transaction, {
          workspaceId: trashed.workspaceId,
          type: 'document.trashed',
          actor: { userId },
          data: { document: webhooks.document(trashed) }
        })
      })
    },

    async create(
      userId: string,
      workspaceId: string,
      input: CreateDocumentInput
    ): Promise<DocumentSummary> {
      const role = await workspaceRole(database, userId, workspaceId)
      if (!role) throw new DocumentNotFoundError()
      if (!workspaceRoleCan(role, { document: ['create'] })) throw new DocumentForbiddenError()
      const created = async (documentId: string) => {
        const document = await findDocument(database, userId, documentId)
        if (!document) throw new DocumentNotFoundError()
        return document
      }
      // An editor names the document it first saves, so a taken id is that editor asking again:
      // the document is its own if it lives in this workspace, and in Trash it takes no saves.
      // This comes before the allowance, which limits new documents only.
      if (input.id && (await holdsDocumentId(database, workspaceId, input.id))) {
        return created(input.id)
      }
      if (await storageLimitReached(database, options.policy, { workspaceId })) {
        throw new StorageQuotaExceededError('The owner holds their whole storage allowance')
      }
      const documentId = input.id ?? crypto.randomUUID()
      const inserted = await database.transaction().execute(async (transaction) => {
        const record = {
          id: documentId,
          workspaceId,
          name: input.name,
          kind: input.kind,
          createdBy: userId
        }
        if (!(await insertDocument(transaction, record))) return false
        await webhooks.record(transaction, {
          workspaceId,
          type: 'document.created',
          actor: { userId },
          data: { document: webhooks.document(record) }
        })
        return true
      })
      // Another create for the same id can land between the check above and this one.
      if (!inserted && !(await holdsDocumentId(database, workspaceId, documentId))) {
        throw new DocumentNotFoundError()
      }
      return created(documentId)
    },
    /** Saving: uploads of revisions and their images, and committing them. */
    ...uploads
  }
}

export type DocumentService = ReturnType<typeof createDocumentService>
