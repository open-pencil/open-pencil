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
  /**
   * For putCanvas, the saves before the parent that this one was made from and replaced in the
   * queue, nearest first; one of them may be uploading, and this save then builds on its upload.
   */
  ancestorRevisions?: number[]
  /**
   * For a putCanvas job parked on a conflict, the provider revision it conflicted with, or null
   * when the provider could not name it: the document waits on the person while its first queued
   * save has one.
   */
  conflict?: { remoteRevision: string | null }
  /**
   * For putCanvas, the document's name the save was made with, which its upload carries. Jobs the
   * previous release queued leave it out and upload with the copy's name.
   */
  name?: string
  /**
   * For a putCanvas save a tab made while in its document's room, whether or not it saved for the
   * room, the room and the edits it counted then; a save without one, as made outside a room or
   * queued by the previous release, is no room's.
   */
  room?: RoomSaveMark
  createdAt: number
  attempts: number
  nextAttemptAt: number
}

/**
 * The room a save was made in and how many edits each of the room's clients had made when it
 * was saved: the save holds no edit beyond those, so once the room counts as many, the room holds
 * everything the save does.
 */
export type RoomSaveMark = {
  id: string
  edits: Record<string, number>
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
  /**
   * The room the save that left this base was made in, as its queued job names it; none for a
   * save of no room, or content that is no save.
   */
  room?: RoomSaveMark
}

/**
 * The conflict a choice was offered for: the save that conflicted, which the choice keeps,
 * discards, or uploads, and the provider revision it conflicted with.
 */
export type StorageConflict = {
  /** The local revision of the save that conflicted. */
  revision: number
  /** The provider revision it conflicted with, or null when the provider could not name it. */
  conflictRevision: string | null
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

/**
 * The queue once `job` is put in: it replaces the older putCanvas jobs of its document that it was
 * made from, never one another window made from other content, which still has to upload. A job
 * that does not say what it was made from, as the previous release queued, replaces them all.
 */
export function supersedePutCanvasJobs(
  jobs: OutboxJob[],
  job: Pick<OutboxJob, 'canvasId' | 'revision' | 'parentRevision'>
): OutboxJob[] {
  return jobs.filter((queued) => {
    if (queued.canvasId !== job.canvasId || queued.type !== 'putCanvas') return true
    if (queued.revision >= job.revision) return true
    return job.parentRevision !== undefined && queued.revision !== job.parentRevision
  })
}

/**
 * `job` as it replaces the queued save it was made from: it builds on what that save built on,
 * which replacing a conflict may have moved on, and on the upload of anything that save was made
 * from, which may be on its way.
 */
export function inheritFromParent(jobs: OutboxJob[], job: OutboxJob): OutboxJob {
  if (job.type !== 'putCanvas' || job.parentRevision == null) return job
  const parent = jobs.find(
    (queued) =>
      queued.type === 'putCanvas' &&
      queued.canvasId === job.canvasId &&
      queued.revision === job.parentRevision &&
      queued.revision < job.revision
  )
  if (!parent) return job
  return {
    ...job,
    baseRevision: parent.baseRevision !== undefined ? parent.baseRevision : job.baseRevision,
    ancestorRevisions: [
      ...(parent.parentRevision != null ? [parent.parentRevision] : []),
      ...(parent.ancestorRevisions ?? [])
    ]
  }
}

/**
 * The jobs that may run now, in queue order: a document's saves upload one at a time and in the
 * order they were made, by local revision, so a save waits while an earlier one is queued.
 */
export function runnableJobs(jobs: OutboxJob[]): OutboxJob[] {
  const first = new Map<string, number>()
  for (const job of jobs) {
    if (job.type !== 'putCanvas') continue
    first.set(job.canvasId, Math.min(first.get(job.canvasId) ?? job.revision, job.revision))
  }
  return jobs.filter((job) => job.type !== 'putCanvas' || first.get(job.canvasId) === job.revision)
}

export function makeJobId(): string {
  return randomHex(8)
}
