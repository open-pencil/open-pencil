import * as v from 'valibot'

import { storageLocationOf } from '@/app/integrations/storage/location'
import type { LocalCanvasMeta, LocalCanvasStore } from '@/app/storage/local-store'
import type { Outbox } from '@/app/storage/sync/outbox'
import { queuedSaves } from '@/app/storage/sync/queued'
import { isParkedJob, PARKED_ATTEMPT_AT } from '@/app/storage/sync/types'
import { emitStorageWorkspaceEvent } from '@/app/storage/workspace/events'

/** A copy's record as the previous release left a conflict on it, which this one no longer has. */
const previousConflictSchema = v.object({
  syncStatus: v.literal('conflict'),
  conflictRevision: v.optional(v.nullable(v.string()), null)
})

/** The previous release's fields gone from a record: pending, with no conflict of its own. */
const settled: Partial<LocalCanvasMeta> & { conflictRevision?: undefined } = {
  syncStatus: 'pending',
  conflictRevision: undefined
}

/**
 * Moves the conflicts the previous release recorded on copies' records onto their parked saves,
 * where this release reads them, so they still wait for the person. A conflicted copy whose save is
 * no longer queued gets one, parked on the conflict, so its edits stay offered rather than unsent.
 * Moving a conflict twice, as two windows starting at once do, leaves it as moving it once.
 */
export async function adoptPreviousConflicts(
  store: LocalCanvasStore,
  outbox: Outbox
): Promise<void> {
  for (const meta of await store.listMetas()) {
    const previous = v.safeParse(previousConflictSchema, meta)
    if (!previous.success) continue
    const conflict = { remoteRevision: previous.output.conflictRevision }
    const first = (await queuedSaves(outbox, meta.id)).at(0)
    if (first && isParkedJob(first) && !first.conflict) {
      await outbox.update({ ...first, conflict })
    } else if (!first && meta.hasFig) {
      await outbox.enqueue({
        // Named by the copy's save, so a second window moving it puts the same job.
        id: `previous-conflict:${meta.id}:${meta.revision}`,
        canvasId: meta.id,
        type: 'putCanvas',
        revision: meta.revision,
        parentRevision: null,
        baseRevision: meta.remoteRevision ?? null,
        nextAttemptAt: PARKED_ATTEMPT_AT,
        conflict
      })
    }
    await store.updateMeta(meta.id, settled)
    emitStorageWorkspaceEvent({ ...storageLocationOf(meta), documentId: meta.id, kind: 'changed' })
  }
}
