import type { StorageLimitNoticeResult, StorageLimitNoticeService } from '#cloud/server/quota'
import { WEBHOOK_DELIVERY_RETENTION_MS } from '#cloud/server/webhooks/delivery'

import { startPeriodicWorker } from '../worker/periodic'
import type { DocumentCleanupResult, DocumentCleanupService } from './documents'
import {
  REVISION_COMPACTION_GRACE_MS,
  type RevisionCompactionResult,
  type RevisionCompactionService
} from './revisions'
import type { UploadCleanupResult, UploadCleanupService } from './uploads'

export type CleanupWorkerOptions = {
  batchSize: number
  documentRetentionMs: number
  /** How long a document deleted forever keeps its files; 0 destroys it at once. */
  documentPurgeGraceMs: number
  intervalMs: number
  leaseDurationMs: number
  signal?: AbortSignal
  onError?: (error: unknown) => void
}

export type CleanupResult = {
  uploads: UploadCleanupResult
  documents: DocumentCleanupResult
  revisions: RevisionCompactionResult | null
  rateLimits: number
  /** Agent pairing codes that expired unexchanged. */
  pairingCodes: number
  /** Webhook deliveries that settled long enough ago to forget. */
  webhookDeliveries: number
  storageLimits: StorageLimitNoticeResult | null
}

export type CleanupServices = {
  documents: DocumentCleanupService
  uploads: UploadCleanupService
  revisions?: RevisionCompactionService
  rateLimits?: { cleanupExpired(before: Date): Promise<number> }
  pairingCodes?: { cleanupExpired(now: Date): Promise<number> }
  webhookDeliveries?: { prune(before: Date): Promise<number> }
  /** Emails accounts whose storage became full; only where the server sends email. */
  storageLimits?: Pick<StorageLimitNoticeService, 'notifyStorageLimits'>
}

export type CleanupWorker = {
  runOnce(): Promise<CleanupResult>
  stop(): Promise<void>
}

export type CleanupPassOptions = Pick<
  CleanupWorkerOptions,
  'batchSize' | 'documentRetentionMs' | 'documentPurgeGraceMs' | 'leaseDurationMs'
>

/** One cleanup pass, for runtimes that schedule passes themselves. */
export async function runCleanup(
  cleanup: CleanupServices,
  options: CleanupPassOptions
): Promise<CleanupResult> {
  const uploads = await cleanup.uploads.cleanupExpiredUploads({
    batchSize: options.batchSize,
    leaseDurationMs: options.leaseDurationMs
  })
  const documents = await cleanup.documents.cleanupDeletedDocuments({
    batchSize: options.batchSize,
    leaseDurationMs: options.leaseDurationMs,
    retentionMs: options.documentRetentionMs,
    purgeGraceMs: options.documentPurgeGraceMs
  })
  const revisions = cleanup.revisions
    ? await cleanup.revisions.compactRevisions({
        batchSize: options.batchSize,
        graceMs: REVISION_COMPACTION_GRACE_MS
      })
    : null
  const rateLimits = cleanup.rateLimits
    ? await cleanup.rateLimits.cleanupExpired(new Date(Date.now() - 24 * 60 * 60_000))
    : 0
  const pairingCodes = cleanup.pairingCodes
    ? await cleanup.pairingCodes.cleanupExpired(new Date())
    : 0
  const webhookDeliveries = cleanup.webhookDeliveries
    ? await cleanup.webhookDeliveries.prune(new Date(Date.now() - WEBHOOK_DELIVERY_RETENTION_MS))
    : 0
  // After documents, so storage they freed counts before anyone is told theirs is full.
  const storageLimits = cleanup.storageLimits
    ? await cleanup.storageLimits.notifyStorageLimits()
    : null
  return {
    uploads,
    documents,
    revisions,
    rateLimits,
    pairingCodes,
    webhookDeliveries,
    storageLimits
  }
}

export function startCleanupWorker(
  cleanup: CleanupServices,
  options: CleanupWorkerOptions
): CleanupWorker {
  return startPeriodicWorker({
    intervalMs: options.intervalMs,
    signal: options.signal,
    onError: options.onError,
    run: () => runCleanup(cleanup, options)
  })
}
