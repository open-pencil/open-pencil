import type { KeptCanvasSave, LocalCanvasStore } from '@/app/storage/local-store/store'
import type { Outbox } from '@/app/storage/sync/outbox'
import type { OutboxJob } from '@/app/storage/sync/types'

/**
 * The file and cover of queued save `revision`: the copy's while it holds that revision, otherwise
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
    const cover = await store.readCover(canvasId, revision)
    // A save between these reads may have set this one aside, and the cover with it.
    if ((await store.getMeta(canvasId))?.revision === revision) {
      if (!fig?.byteLength) throw new Error('Local document missing for sync')
      return { fig, cover }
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
 * Drops kept saves no job in `jobs`, the queue, uploads, as a crash between an upload and its
 * cleanup leaves.
 */
export async function pruneKeptSaves(store: LocalCanvasStore, jobs: OutboxJob[]): Promise<void> {
  const queued = new Set(
    jobs.filter((job) => job.type === 'putCanvas').map((job) => `${job.canvasId}\n${job.revision}`)
  )
  for (const kept of await store.listKeptSaves()) {
    if (!queued.has(`${kept.id}\n${kept.revision}`))
      await store.dropKeptSaves(kept.id, kept.revision)
  }
}
