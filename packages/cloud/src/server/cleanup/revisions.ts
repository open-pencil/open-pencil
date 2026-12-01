import type { CloudDatabase } from '#cloud/server/db'
import { IMAGE_RELEASE_GRACE_MS, releaseUnusedImages } from '#cloud/server/documents/images'
import { historyStart, LIMITED_HISTORY_DAYS } from '#cloud/server/documents/versions/history'
import { reportCloudError, type CloudErrorReporter } from '#cloud/server/errors'
import type { ObjectStore } from '#cloud/server/objects'
import type { CloudPolicyContext } from '#cloud/server/policy/keys'
import type { CloudPolicy } from '#cloud/server/policy/policy'
import { groupBy, sumBy, uniq } from 'es-toolkit'
import type { Kysely, Transaction } from 'kysely'

import { unreferencedObject } from './objects'

/** How long a save between versions is kept before compaction may delete it. */
export const REVISION_COMPACTION_GRACE_MS = 24 * 60 * 60_000
/**
 * How long a stored file nothing refers to is left alone: a collaboration room records its next
 * snapshot's file before writing it and points the room at it moments later.
 */
export const OBJECT_SWEEP_GRACE_MS = 15 * 60_000

export type RevisionCompactionOptions = {
  batchSize: number
  /** How long a save stays before it can be compacted, so recent work is never lost to it. */
  graceMs: number
  now?: Date
}

export type RevisionCompactionResult = {
  versionsPruned: number
  /** Images no revision used any more, released after their grace period. */
  imagesReleased: number
  revisionsDeleted: number
  objectsDeleted: number
  bytesReclaimed: number
  failed: number
}

export type RevisionCompactionService = {
  compactRevisions(options: RevisionCompactionOptions): Promise<RevisionCompactionResult>
}

/**
 * Keeps a document's stored history to its versions. A save that is neither the document's
 * current state nor kept by a version is deleted once it is older than the grace period, and its
 * file with it when nothing else uses it; a workspace without full history first loses the
 * versions older than its 30 days, except those a library was published at.
 */
export function createRevisionCompactionService(
  database: Kysely<CloudDatabase>,
  objects: ObjectStore,
  options: {
    policy?: CloudPolicy
    deploymentMode?: CloudPolicyContext['deploymentMode']
    /** Where each step compaction couldn't finish is reported; a pass carries on with the rest. */
    reportError?: CloudErrorReporter
  } = {}
): RevisionCompactionService {
  const deploymentMode = options.deploymentMode ?? 'self-hosted'
  const report = (message: string, error: unknown, resources?: Record<string, string>) =>
    reportCloudError(options.reportError, message, error, { source: 'cleanup', resources })
  async function pruneVersions(now: Date, batchSize: number): Promise<number> {
    if (!options.policy) return 0
    const limitedBefore = new Date(now.getTime() - LIMITED_HISTORY_DAYS * 24 * 60 * 60_000)
    const workspaces = await database
      .selectFrom('documentVersion')
      .innerJoin('document', 'document.id', 'documentVersion.documentId')
      .select('document.workspaceId')
      .distinct()
      .where('documentVersion.createdAt', '<', limitedBefore)
      .execute()
    let pruned = 0
    for (const { workspaceId } of workspaces) {
      const start = await historyStart(database, options.policy, deploymentMode, workspaceId, now)
      if (!start) continue
      const deleted = await database
        .deleteFrom('documentVersion')
        .where('id', 'in', (query) =>
          query
            .selectFrom('documentVersion as version')
            .innerJoin('document', 'document.id', 'version.documentId')
            .select('version.id')
            .where('document.workspaceId', '=', workspaceId)
            .where('version.createdAt', '<', start)
            // The document's current state stays listed however old it is.
            .whereRef('version.revisionId', '!=', 'document.currentRevisionId')
            // So does each version a library was published at, which files using it still name.
            .where('version.libraryObjectId', 'is', null)
            .limit(batchSize)
        )
        .executeTakeFirst()
      pruned += Number(deleted.numDeletedRows)
    }
    return pruned
  }

  /** Saves that may go: old, unversioned, not current, in a document that is not deleted. */
  function compactable(source: Kysely<CloudDatabase> | Transaction<CloudDatabase>, before: Date) {
    return source
      .selectFrom('documentRevision')
      .innerJoin('document', 'document.id', 'documentRevision.documentId')
      .where('documentRevision.createdAt', '<', before)
      .where('document.deletedAt', 'is', null)
      .where((expression) =>
        expression.or([
          expression('document.currentRevisionId', 'is', null),
          expression('document.currentRevisionId', '!=', expression.ref('documentRevision.id'))
        ])
      )
      .where((expression) =>
        expression.not(
          expression.exists(
            expression
              .selectFrom('documentVersion')
              .select('documentVersion.id')
              .whereRef('documentVersion.revisionId', '=', 'documentRevision.id')
          )
        )
      )
  }

  /** A file no revision refers to: freed by compaction, waiting for the object store. */
  function unreferencedObjects(source: Kysely<CloudDatabase> | Transaction<CloudDatabase>) {
    return source.selectFrom('storageObject').where(unreferencedObject)
  }

  /**
   * Deletes up to `limit` compactable saves of one document and returns the bytes of files nothing
   * refers to any more to the workspace's usage. Their rows stay until the files are gone, so a
   * delete that fails is tried again on the next pass.
   */
  async function compactDocument(
    documentId: string,
    workspaceId: string,
    before: Date,
    limit: number
  ) {
    return database.transaction().execute(async (transaction) => {
      // Saves and restores lock the document too, so none can keep a revision deleted here.
      await transaction
        .selectFrom('document')
        .select('id')
        .where('id', '=', documentId)
        .forUpdate()
        .executeTakeFirst()
      const revisions = await compactable(transaction, before)
        .select(['documentRevision.id', 'documentRevision.storageObjectId'])
        .where('documentRevision.documentId', '=', documentId)
        .limit(limit)
        .execute()
      if (revisions.length === 0) return { revisions: 0, bytes: 0 }
      await transaction
        .deleteFrom('documentRevision')
        .where(
          'id',
          'in',
          revisions.map((revision) => revision.id)
        )
        .execute()
      const freed = await unreferencedObjects(transaction)
        .select('byteSize')
        .where('id', 'in', uniq(revisions.map((revision) => revision.storageObjectId)))
        .execute()
      const bytes = sumBy(freed, (object) => Number(object.byteSize))
      if (bytes > 0) {
        await transaction
          .updateTable('workspaceStorageUsage')
          .set({
            committedBytes: (expression) => expression('committedBytes', '-', bytes),
            updatedAt: new Date()
          })
          .where('workspaceId', '=', workspaceId)
          .execute()
      }
      return { revisions: revisions.length, bytes }
    })
  }

  /** Deletes freed files from the object store, then their rows; a failure stays for next time. */
  async function sweepObjects(now: Date, batchSize: number, result: RevisionCompactionResult) {
    const freed = await unreferencedObjects(database)
      .select(['id', 'objectKey'])
      .where('createdAt', '<', new Date(now.getTime() - OBJECT_SWEEP_GRACE_MS))
      .limit(batchSize)
      .execute()
    for (const object of freed) {
      try {
        await objects.delete(object.objectKey)
        await database
          .deleteFrom('storageObject')
          .where('id', '=', object.id)
          .where(unreferencedObject)
          .execute()
        result.objectsDeleted++
      } catch (error) {
        result.failed++
        await report(`Deleting file ${object.id} failed`, error)
      }
    }
  }

  return {
    async compactRevisions(input) {
      const now = input.now ?? new Date()
      const before = new Date(now.getTime() - input.graceMs)
      const result: RevisionCompactionResult = {
        versionsPruned: await pruneVersions(now, input.batchSize),
        imagesReleased: 0,
        revisionsDeleted: 0,
        objectsDeleted: 0,
        bytesReclaimed: 0,
        failed: 0
      }
      const candidates = await compactable(database, before)
        .select(['documentRevision.documentId', 'document.workspaceId'])
        .limit(input.batchSize)
        .execute()
      let capacity = input.batchSize
      for (const [documentId, rows] of Object.entries(
        groupBy(candidates, (row) => row.documentId)
      )) {
        const workspaceId = rows[0]?.workspaceId
        if (!workspaceId || capacity <= 0) continue
        try {
          const compacted = await compactDocument(documentId, workspaceId, before, capacity)
          capacity -= compacted.revisions
          result.revisionsDeleted += compacted.revisions
          result.bytesReclaimed += compacted.bytes
        } catch (error) {
          result.failed++
          await report(`Compacting document ${documentId} failed`, error, {
            documentId,
            workspaceId
          })
        }
      }
      // Compaction just freed the images of the saves it deleted; the release lets their grace pass.
      // A release that raced a save referring to an image fails whole and is tried next time.
      try {
        const images = await releaseUnusedImages(
          database,
          new Date(now.getTime() - IMAGE_RELEASE_GRACE_MS),
          input.batchSize
        )
        result.imagesReleased = images.released
        result.bytesReclaimed += images.bytes
      } catch (error) {
        result.failed++
        await report('Releasing unused images failed', error)
      }
      await sweepObjects(now, input.batchSize, result)
      return result
    }
  }
}
