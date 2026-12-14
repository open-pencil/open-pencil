import { randomHex } from '@open-pencil/std/random'

export type OutboxJobType = 'putCanvas' | 'deleteCanvas'

export type OutboxJob = {
  id: string
  canvasId: string
  type: OutboxJobType
  /** Local revision for putCanvas; used to supersede older puts. */
  revision: number
  /**
   * For putCanvas, the local revision the saved content was made from: the copy's revision the
   * saving tab last read or wrote. Null when it is none, as a room's document.
   */
  parentRevision?: number | null
  /**
   * For putCanvas, the provider revision the saved content builds on, unless the parent's own
   * upload created a newer one. Jobs queued before tabs knew their base leave it out and build on
   * the copy's `remoteRevision`.
   */
  baseRevision?: string | null
  createdAt: number
  attempts: number
  nextAttemptAt: number
}

/**
 * What a tab's content was made from, so its saves build on that and not on whatever another
 * window of the document stored since.
 */
export type StorageSaveBase = {
  /** The local copy's revision the content is, or null when it is none, as a room's document. */
  localRevision: number | null
  /** The provider revision the content builds on. */
  remoteRevision: string | null
}

/** A document's bytes as a tab shows them, with what they were made from. */
export type StorageContentWithBase = {
  bytes: Uint8Array
  base: StorageSaveBase
}

export type SyncUIState = 'idle' | 'syncing' | 'offline' | 'error'

/**
 * When a job that waits for the person, such as a conflict or storage that refuses it, would run
 * next: never, until something resets it.
 */
export const PARKED_ATTEMPT_AT = Number.MAX_SAFE_INTEGER

export function isParkedJob(job: OutboxJob): boolean {
  return job.nextAttemptAt === PARKED_ATTEMPT_AT
}

/** Pure helper: drop older putCanvas jobs for same canvas when a newer revision is enqueued. */
export function supersedePutCanvasJobs(
  jobs: OutboxJob[],
  canvasId: string,
  revision: number
): OutboxJob[] {
  return jobs.filter((job) => {
    if (job.canvasId !== canvasId || job.type !== 'putCanvas') return true
    return job.revision >= revision
  })
}

export function makeJobId(): string {
  return randomHex(8)
}
