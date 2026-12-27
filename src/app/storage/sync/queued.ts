import type { KeptCanvasSave, LocalCanvasStore } from '@/app/storage/local-store/store'
import type { LocalCanvasMeta } from '@/app/storage/local-store/types'
import { madeFrom } from '@/app/storage/sync/base'
import { getOutbox, type Outbox } from '@/app/storage/sync/outbox'
import type { OutboxJob } from '@/app/storage/sync/types'

/** The documents with a save still queued to upload, parked or not. */
export async function documentsWithQueuedSaves(
  outbox: Outbox = getOutbox()
): Promise<ReadonlySet<string>> {
  const jobs = await outbox.list()
  return new Set(jobs.filter((job) => job.type === 'putCanvas').map((job) => job.canvasId))
}

/**
 * Whether a copy holds work its storage lacks: a status short of synced, or a save still queued,
 * as one set aside for another window and parked on a conflict is beside an uploaded copy.
 */
export function hasUnsentWork(
  meta: Pick<LocalCanvasMeta, 'id' | 'syncStatus'>,
  queued: ReadonlySet<string>
): boolean {
  return meta.syncStatus !== 'synced' || queued.has(meta.id)
}

/**
 * The file, cover, and statuses of queued save `revision`: the copy's while it holds that revision, otherwise
 * the ones kept aside when another window's save took the copy. Null for a save replaced since.
 */
export async function readQueuedSave(
  store: LocalCanvasStore,
  canvasId: string,
  revision: number
): Promise<KeptCanvasSave | null> {
  const meta = await store.getMeta(canvasId)
  if (meta?.revision === revision && meta.hasFig) {
    const fig = await store.readFig(canvasId)
    const extras = await store.readRevisionExtras(canvasId, revision)
    // A save between these reads may have set this one aside, and its cover and statuses with it.
    if ((await store.getMeta(canvasId))?.revision === revision) {
      if (!fig?.byteLength) throw new Error('Local document missing for sync')
      return { fig, ...extras }
    }
  }
  return store.readKeptSave(canvasId, revision)
}

/** A document's queued saves, earliest first: the first is the one that uploads, or conflicted. */
export async function queuedSaves(outbox: Outbox, canvasId: string): Promise<OutboxJob[]> {
  return (await outbox.list())
    .filter((job) => job.canvasId === canvasId && job.type === 'putCanvas')
    .sort((left, right) => left.revision - right.revision)
}

/**
 * Drops kept saves nothing can upload any more, as a crash between an upload or a replacement and
 * its cleanup leaves: the one that uploaded last, one a queued save was made from and replaced, or
 * one of a document gone. A kept save without its job is not enough, since the window that made it
 * may not have queued it yet, and neither is a later save's upload, which may not be made from it.
 */
export async function pruneKeptSaves(store: LocalCanvasStore, outbox: Outbox): Promise<void> {
  const kept = await store.listKeptSaves()
  if (kept.length === 0) return
  const jobs = (await outbox.list()).filter((job) => job.type === 'putCanvas')
  for (const { id, revision } of kept) {
    const saves = jobs.filter((job) => job.canvasId === id)
    if (saves.some((job) => job.revision === revision)) continue
    const copy = await store.getMeta(id)
    const done =
      !copy ||
      copy.tombstoned ||
      copy.syncedRevision === revision ||
      saves.some((job) => madeFrom(job).includes(revision))
    if (done) await store.dropKeptSaves(id, revision)
  }
}
