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

/** One window at a time moves conflicts, each on the records as the last one left them. */
const PREVIOUS_CONFLICTS_LOCK = 'open-pencil:storage:previous-conflicts'

/** Runs `move` while no other window moves conflicts: under a Web Lock where the runtime has them. */
function oneWindowAtATime(move: () => Promise<void>): Promise<void> {
  const locks: LockManager | undefined =
    typeof navigator === 'undefined' ? undefined : navigator.locks
  return locks ? locks.request(PREVIOUS_CONFLICTS_LOCK, move) : move()
}

/**
 * Moves the conflicts the previous release recorded on copies' records onto their parked saves,
 * where this release reads them, so they still wait for the person. A conflicted copy whose save is
 * no longer queued gets one, parked on the conflict, so its edits stay offered rather than unsent.
 * Windows move them in turn, `exclusively`, so one starting meanwhile reads the records as the
 * first and the person left them, and moves nothing resolved since. Each save is written before
 * its record, so a move cut short leaves the record to move again.
 */
export function adoptPreviousConflicts(
  store: LocalCanvasStore,
  outbox: Outbox,
  exclusively: (move: () => Promise<void>) => Promise<void> = oneWindowAtATime
): Promise<void> {
  return exclusively(() => movePreviousConflicts(store, outbox))
}

async function movePreviousConflicts(store: LocalCanvasStore, outbox: Outbox): Promise<void> {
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
        name: meta.name,
        parentRevision: null,
        baseRevision: meta.remoteRevision ?? null,
        nextAttemptAt: PARKED_ATTEMPT_AT,
        conflict
      })
    }
    // Only over the record read: taking the stored version since rewrote it.
    await store.updateMeta(meta.id, settled, { expectedRevision: meta.revision })
    emitStorageWorkspaceEvent({ ...storageLocationOf(meta), documentId: meta.id, kind: 'changed' })
  }
}
