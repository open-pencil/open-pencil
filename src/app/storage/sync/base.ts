import type { LocalCanvasMeta } from '@/app/storage/local-store/types'
import type { OutboxJob, StorageSaveBase } from '@/app/storage/sync/types'

type CopyRevisions = Pick<
  LocalCanvasMeta,
  'revision' | 'remoteRevision' | 'syncedRevision' | 'syncedRemoteRevision'
>

/**
 * The provider revision content made from `base` builds on: the one its own last save became
 * once that upload is done; while the copy still holds that save, the one the copy's bytes
 * build on, which replacing a conflict moves on; otherwise the one it was made from.
 */
export function remoteBaseOf(base: StorageSaveBase, copy: CopyRevisions | null): string | null {
  if (base.localRevision !== null && copy) {
    if (copy.syncedRevision === base.localRevision) return copy.syncedRemoteRevision ?? null
    if (copy.revision === base.localRevision) return copy.remoteRevision ?? null
  }
  return base.remoteRevision
}

/**
 * The provider revision a queued save builds on: the one a save it was made from became, once
 * that upload is done, otherwise the one it was made on. Jobs queued before tabs knew their base
 * build on the copy's.
 */
export function uploadBaseOf(job: OutboxJob, copy: CopyRevisions): string | null {
  if (job.baseRevision === undefined) return copy.remoteRevision ?? null
  if (copy.syncedRevision != null && madeFrom(job).includes(copy.syncedRevision)) {
    return copy.syncedRemoteRevision ?? null
  }
  return job.baseRevision
}

/** The local revisions a queued save was made from, its parent first, whose upload it builds on. */
export function madeFrom(job: Pick<OutboxJob, 'parentRevision' | 'ancestorRevisions'>): number[] {
  return [
    ...(job.parentRevision != null ? [job.parentRevision] : []),
    ...(job.ancestorRevisions ?? [])
  ]
}
