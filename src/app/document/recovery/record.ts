import type { RecoverySnapshotInput, RecoverySnapshotMeta } from '@/app/document/recovery/types'

/** The record a store keeps of a copy written now, without its bytes. */
export function recoveryRecord(input: RecoverySnapshotInput): RecoverySnapshotMeta {
  return {
    id: input.id,
    sessionId: input.sessionId,
    documentName: input.documentName || 'Untitled',
    updatedAt: new Date().toISOString(),
    byteLength: input.figBytes instanceof Blob ? input.figBytes.size : input.figBytes.byteLength,
    formatVersion: 1,
    source: input.source ?? null
  }
}
