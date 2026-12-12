import type {
  CloudLibrary,
  CloudLibraryDownload,
  CreateLibraryUploadInput,
  PublishLibraryInput
} from '#cloud/contract'
import type { CloudDatabase } from '#cloud/server/db'
import { lockForTransaction } from '#cloud/server/db/expressions'
import {
  DocumentConflictError,
  DocumentNotFoundError,
  UploadInvalidError
} from '#cloud/server/documents/errors'
import { DOWNLOAD_LIFETIME_MS } from '#cloud/server/documents/images'
import { writableDocument } from '#cloud/server/documents/limits'
import { workspaceRole } from '#cloud/server/documents/repository'
import type { DocumentServiceOptions } from '#cloud/server/documents/service'
import type { CreateDocumentUploadResult } from '#cloud/server/documents/types'
import type { createDocumentUploads } from '#cloud/server/documents/uploads'
import type { ObjectStore } from '#cloud/server/objects'
import type { StorageQuotaService } from '#cloud/server/quota'
import type { Kysely, SelectQueryBuilder, Transaction } from 'kysely'

import { LibraryTakenError } from './errors'

type ObjectUploads = ReturnType<typeof createDocumentUploads>['objectUploads']

/** A document version's library columns, as `LIBRARY_COLUMNS` selects them. */
export type LibraryRow = {
  libraryId: string | null
  libraryRevisionId: string | null
  libraryName: string | null
  libraryAssetCount: number | null
  libraryPublishedAt: Date | null
  documentId: string
  id: string
}

/** The columns of a version that say which library revision it holds. */
export const LIBRARY_COLUMNS = [
  'documentVersion.id',
  'documentVersion.documentId',
  'documentVersion.libraryId',
  'documentVersion.libraryRevisionId',
  'documentVersion.libraryName',
  'documentVersion.libraryAssetCount',
  'documentVersion.libraryPublishedAt'
] as const

/** A version's library as Cloud lists it, or not found for a version that holds none. */
export function libraryOf(row: LibraryRow, available = true): CloudLibrary {
  if (
    row.libraryId === null ||
    row.libraryRevisionId === null ||
    row.libraryName === null ||
    row.libraryAssetCount === null ||
    row.libraryPublishedAt === null
  ) {
    throw new DocumentNotFoundError()
  }
  return {
    libraryId: row.libraryId,
    revisionId: row.libraryRevisionId,
    name: row.libraryName,
    assetCount: row.libraryAssetCount,
    publishedAt: row.libraryPublishedAt.toISOString(),
    documentId: row.documentId,
    versionId: row.id,
    available
  }
}

/**
 * The newest revision of `libraryId` the documents `documentIds` selects published, or the one
 * `revisionId` names, with where to download its file; not found when none of them holds it.
 */
export async function downloadLibraryRevision<TB extends keyof CloudDatabase>(input: {
  database: Kysely<CloudDatabase>
  objects: ObjectStore
  documentIds: SelectQueryBuilder<CloudDatabase, TB, { id: string }>
  libraryId: string
  revisionId?: string
}): Promise<CloudLibraryDownload> {
  let query = input.database
    .selectFrom('documentVersion')
    .innerJoin('storageObject', 'storageObject.id', 'documentVersion.libraryObjectId')
    .select([
      ...LIBRARY_COLUMNS,
      'storageObject.objectKey',
      'storageObject.checksum',
      'storageObject.byteSize'
    ])
    .where('documentVersion.documentId', 'in', input.documentIds)
    .where('documentVersion.libraryId', '=', input.libraryId)
  if (input.revisionId) {
    query = query.where('documentVersion.libraryRevisionId', '=', input.revisionId)
  }
  const row = await query.orderBy('documentVersion.libraryPublishedAt', 'desc').executeTakeFirst()
  if (!row) throw new DocumentNotFoundError()
  const expiresAt = new Date(Date.now() + DOWNLOAD_LIFETIME_MS)
  return {
    library: libraryOf(row),
    checksum: row.checksum,
    byteSize: Number(row.byteSize),
    download: await input.objects.createDownload({ key: row.objectKey, expiresAt })
  }
}

/**
 * A workspace's libraries. A library is a document its editors published: each version they
 * published it at holds the file the editor builds of it, and the newest is what the workspace
 * lists. A library's ID names one document of a workspace, the first to publish it there.
 */
export function createDocumentLibraries(
  database: Kysely<CloudDatabase>,
  objects: ObjectStore,
  {
    uploads,
    quota,
    options
  }: {
    uploads: ObjectUploads
    quota: StorageQuotaService
    options: Pick<DocumentServiceOptions, 'policy' | 'technicalMaximumUploadBytes'>
  }
) {
  async function requireMember(userId: string, workspaceId: string): Promise<void> {
    if (!(await workspaceRole(database, userId, workspaceId))) throw new DocumentNotFoundError()
  }

  /**
   * Lands a library upload on the version it publishes, once the library's ID is the document's
   * and the revision follows the library's newest.
   */
  async function landLibrary(
    transaction: Transaction<CloudDatabase>,
    {
      uploadId,
      objectKey,
      workspaceId,
      documentId,
      versionId,
      stored,
      library
    }: {
      uploadId: string
      objectKey: string
      workspaceId: string
      documentId: string
      versionId: string
      stored: { checksum: string; byteSize: number; contentType: string }
      library: PublishLibraryInput['library']
    }
  ): Promise<void> {
    // Saves, restores, and publishes lock the document, so two publishes take turns.
    await transaction
      .selectFrom('document')
      .select('id')
      .where('id', '=', documentId)
      .forUpdate()
      .executeTakeFirstOrThrow()
    // Two documents publishing one ID at once take turns, so only the first holds it.
    await lockForTransaction(transaction, `library:${workspaceId}:${library.libraryId}`)
    // A document in Trash or taken down keeps its ID, so restoring it never finds it taken.
    const taken = await transaction
      .selectFrom('documentVersion')
      .innerJoin('document', 'document.id', 'documentVersion.documentId')
      .select('documentVersion.id')
      .where('document.workspaceId', '=', workspaceId)
      .where('document.purgedAt', 'is', null)
      .where('documentVersion.libraryObjectId', 'is not', null)
      .where('documentVersion.libraryId', '=', library.libraryId)
      .where('documentVersion.documentId', '!=', documentId)
      .executeTakeFirst()
    if (taken) throw new LibraryTakenError()
    // A published version keeps its file, which documents using that revision still read.
    const version = await transaction
      .selectFrom('documentVersion')
      .select('libraryObjectId')
      .where('id', '=', versionId)
      .where('documentId', '=', documentId)
      .executeTakeFirst()
    if (!version) throw new DocumentNotFoundError()
    if (version.libraryObjectId !== null) throw new DocumentConflictError()
    const newest = await transaction
      .selectFrom('documentVersion')
      .select('libraryRevisionId')
      .where('documentId', '=', documentId)
      .where('libraryId', '=', library.libraryId)
      .where('libraryObjectId', 'is not', null)
      .orderBy('libraryPublishedAt', 'desc')
      .executeTakeFirst()
    if ((newest?.libraryRevisionId ?? null) !== library.previousRevisionId) {
      throw new DocumentConflictError()
    }
    const storageObjectId = crypto.randomUUID()
    await transaction
      .insertInto('storageObject')
      .values({
        id: storageObjectId,
        objectKey,
        checksum: stored.checksum,
        byteSize: stored.byteSize,
        contentType: stored.contentType
      })
      .execute()
    const updated = await transaction
      .updateTable('documentVersion')
      .set({
        libraryId: library.libraryId,
        libraryRevisionId: library.revisionId,
        libraryName: library.name,
        libraryAssetCount: library.assetCount,
        libraryPublishedAt: new Date(),
        libraryObjectId: storageObjectId
      })
      .where('id', '=', versionId)
      .where('documentId', '=', documentId)
      .executeTakeFirst()
    if (Number(updated.numUpdatedRows) === 0) throw new DocumentNotFoundError()
    await transaction
      .updateTable('upload')
      .set({ status: 'committed', finalizationStartedAt: null })
      .where('id', '=', uploadId)
      .execute()
    await quota.commitInTransaction(transaction, uploadId)
  }

  async function publishedVersion(documentId: string, versionId: string): Promise<CloudLibrary> {
    const row = await database
      .selectFrom('documentVersion')
      .select(LIBRARY_COLUMNS)
      .where('documentVersion.id', '=', versionId)
      .where('documentVersion.documentId', '=', documentId)
      .executeTakeFirst()
    if (!row) throw new DocumentNotFoundError()
    return libraryOf(row)
  }

  return {
    /** The workspace's libraries, each at the version it was last published at. */
    /**
     * The workspace's libraries, each at the version it was last published at. One whose document
     * is in Trash or taken down is listed unavailable, since its ID is still the document's.
     */
    async list(userId: string, workspaceId: string): Promise<CloudLibrary[]> {
      await requireMember(userId, workspaceId)
      const rows = await database
        .selectFrom('documentVersion')
        .innerJoin('document', 'document.id', 'documentVersion.documentId')
        .select([...LIBRARY_COLUMNS, 'document.deletedAt', 'document.disabledAt'])
        .where('document.workspaceId', '=', workspaceId)
        .where('document.purgedAt', 'is', null)
        .where('documentVersion.libraryObjectId', 'is not', null)
        .distinctOn('documentVersion.libraryId')
        .orderBy('documentVersion.libraryId')
        .orderBy('documentVersion.libraryPublishedAt', 'desc')
        .execute()
      return rows
        .map((row) => libraryOf(row, row.deletedAt === null && row.disabledAt === null))
        .sort((a, b) => a.name.localeCompare(b.name, 'en'))
    },

    /** A revision of one of the workspace's libraries, its newest by default, and its file. */
    async download(
      userId: string,
      workspaceId: string,
      libraryId: string,
      revisionId?: string
    ): Promise<CloudLibraryDownload> {
      await requireMember(userId, workspaceId)
      const documentIds = database
        .selectFrom('document')
        .select('document.id')
        .where('document.workspaceId', '=', workspaceId)
        .where('document.deletedAt', 'is', null)
        .where('document.disabledAt', 'is', null)
      return downloadLibraryRevision({ database, objects, documentIds, libraryId, revisionId })
    },

    /** An upload of the file a library revision of the document holds, which `publish` lands. */
    async createUpload(
      userId: string,
      documentId: string,
      input: CreateLibraryUploadInput
    ): Promise<CreateDocumentUploadResult> {
      const { document, maximumFileBytes, maximumStorageBytes } = await writableDocument(
        database,
        options,
        userId,
        documentId
      )
      if (input.byteSize > maximumFileBytes) throw new UploadInvalidError()
      return uploads.offerUpload(
        userId,
        {
          documentId,
          workspaceId: document.workspaceId,
          kind: 'library',
          baseRevisionId: null,
          key: (uploadId) =>
            `documents/${document.workspaceId}/${documentId}/libraries/${uploadId}.json`,
          maximumStorageBytes
        },
        input
      )
    },

    /**
     * Publishes a version of the document as a library with the file an upload sent. Trying again
     * after the upload landed answers what it published.
     */
    async publish(
      userId: string,
      documentId: string,
      versionId: string,
      input: PublishLibraryInput
    ): Promise<CloudLibrary> {
      const upload = await uploads.ownUpload(userId, input.uploadId, input.checksum)
      if (upload.documentId !== documentId || upload.kind !== 'library') {
        throw new DocumentNotFoundError()
      }
      if (upload.status !== 'committed') {
        await uploads.refuseAtStorageLimit(documentId)
        await uploads.finalizeUpload(upload, input.multipart, (stored) =>
          database.transaction().execute((transaction) =>
            landLibrary(transaction, {
              uploadId: upload.id,
              objectKey: upload.objectKey,
              workspaceId: upload.workspaceId,
              documentId,
              versionId,
              stored,
              library: input.library
            })
          )
        )
      }
      return publishedVersion(documentId, versionId)
    }
  }
}

export type DocumentLibraries = ReturnType<typeof createDocumentLibraries>
