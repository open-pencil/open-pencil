import { isEqual, omit } from 'es-toolkit'

import { IS_BROWSER } from '@open-pencil/core/constants'
import { minOf } from '@open-pencil/std/arrays'
import { errorMessage } from '@open-pencil/std/errors'
import { BACKOFF, backoffDelay } from '@open-pencil/std/timing'

import {
  describeDiagnosticError,
  recordStorageFailure,
  storageOperationForJob
} from '@/app/diagnostics'
import {
  activeStorageProviderID,
  openStorageAdapter,
  storageLocationOf,
  StorageDocumentInTrashError,
  StorageRevisionConflictError,
  StorageUnavailableError,
  type StorageLocation
} from '@/app/integrations/storage'
import { evictLocalFigCache } from '@/app/storage/cache-eviction'
import { getLocalCanvasStore, type LocalCanvasMeta } from '@/app/storage/local-store'
import { LocalCopyChangedError } from '@/app/storage/local-store/meta'
import { uploadBaseOf } from '@/app/storage/sync/base'
import { getOutbox, type Outbox } from '@/app/storage/sync/outbox'
import { setUploadProgress } from '@/app/storage/sync/progress'
import { pruneKeptSaves, readQueuedSave } from '@/app/storage/sync/queued'
import { setPendingSyncCount, setSyncUI, syncUIState } from '@/app/storage/sync/status'
import { inEngineTurn } from '@/app/storage/sync/turns'
import {
  isParkedJob,
  PARKED_ATTEMPT_AT,
  runnableJobs,
  type OutboxJob
} from '@/app/storage/sync/types'
import { adoptPreviousConflicts } from '@/app/storage/sync/upgrade'
import { emitStorageWorkspaceEvent } from '@/app/storage/workspace/events'

const MAX_ATTEMPTS = 8

let pumping = false
let wakeTimer: ReturnType<typeof setTimeout> | null = null
let onlineBound = false

function isOnline(): boolean {
  // Runtimes without a network indicator, such as workers and tests, count as online.
  if (typeof navigator === 'undefined') return true
  const online: unknown = Reflect.get(navigator, 'onLine')
  return online !== false
}

/** How long after its `attempts`th failure a job is tried again. */
function backoffMs(attempts: number): number {
  return backoffDelay(attempts - 1, BACKOFF.retry)
}

export function nextSyncWakeDelay(jobs: OutboxJob[], now = Date.now()): number | null {
  if (jobs.length === 0) return null
  const nextAt = minOf(jobs.map((job) => job.nextAttemptAt))
  return nextAt === PARKED_ATTEMPT_AT ? null : Math.max(250, nextAt - now)
}

function isPermanentError(error: unknown): boolean {
  if (!(error instanceof Error)) return false
  const msg = error.message.toLowerCase()
  return (
    msg.includes('403') ||
    msg.includes('401') ||
    msg.includes('access denied') ||
    msg.includes('invalid access key')
  )
}

/** The document `job` belongs to, as its copy names it, and where it is stored. */
async function documentOf(job: OutboxJob) {
  const meta = await getLocalCanvasStore().getMeta(job.canvasId)
  const location = meta ? storageLocationOf(meta) : { providerId: activeStorageProviderID.value }
  return { meta, location }
}

type JobDocument = Awaited<ReturnType<typeof documentOf>>

async function runJob(job: OutboxJob, { meta, location }: JobDocument): Promise<void> {
  const store = getLocalCanvasStore()
  const adapter = await openStorageAdapter(location)

  if (job.type === 'deleteCanvas') {
    await adapter.deleteDocument(job.canvasId)
    // Keep the tombstoned row: reconcile purges it once the remote listing
    // confirms the object is gone. Removing it here opened a race where a
    // concurrent reconcile re-seeded the canvas from a stale remote listing.
    await store.updateMeta(job.canvasId, { syncStatus: 'synced', lastSyncError: null })
    await store.dropKeptSaves(job.canvasId)
    return
  }

  if (!meta || meta.tombstoned) {
    // Nothing to put
    await store.dropKeptSaves(job.canvasId, job.revision)
    return
  }

  // Uploaded already, as an attempt that failed after its upload landed: only its local work is
  // left. The cover went in the same request as the file, so nothing is left to send.
  if (meta.syncedRevision === job.revision) {
    await finishUpload(job, location, meta.syncedRemoteRevision ?? null)
    return
  }
  // A provider that names no revisions has no base for this save to conflict with, so a save
  // older than one already stored there would replace it: as before saves were set aside for
  // their turn, the newer upload stands and this one is not sent.
  if (
    meta.syncedRemoteRevision === null &&
    meta.syncedRevision != null &&
    meta.syncedRevision > job.revision
  ) {
    await store.dropKeptSaves(job.canvasId, job.revision)
    return
  }
  const save = await readQueuedSave(store, job.canvasId, job.revision)
  // Replaced by a later save made from it, which uploads instead.
  if (!save) return
  setUploadProgress(job.canvasId, 0)
  let written: { revision: string | null }
  try {
    written = await adapter.putDocument(
      job.canvasId,
      save.fig,
      {
        // The name it was saved with: a rename in another window since goes with that window's save.
        name: job.name ?? meta.name,
        updatedAt: meta.updatedAt
      },
      ({ transferredBytes, totalBytes }) => {
        if (totalBytes) setUploadProgress(job.canvasId, transferredBytes / totalBytes)
      },
      { baseRevision: uploadBaseOf(job, meta), cover: save.cover }
    )
  } finally {
    setUploadProgress(job.canvasId, null)
  }
  // Later saves made from this one build on what was just stored, even when they arrived
  // mid-upload; saves made from anything else keep the revision they were made from.
  // Recorded whether or not the provider names revisions, so a retry after this finishes only
  // what is left here rather than sending the save again.
  // Not over another window's record of the same save: one it rebased meanwhile, as a replace
  // after this upload's answer was delayed, runs again from the queue, and one it sent and
  // finished is recorded as its upload stored it, which this older answer must not undo. A save
  // made from this one that took its place in the queue builds on this upload, which is recorded.
  const queued = (await getOutbox().list()).find((candidate) => candidate.id === job.id)
  if (queued && !sameSave(job)(queued)) return
  const recorded = await store.updateMeta(
    job.canvasId,
    { syncedRevision: job.revision, syncedRemoteRevision: written.revision },
    queued ? {} : { unlessSyncedSince: job.revision }
  )
  if (!recorded) return
  await finishUpload(job, location, written.revision, save.fig)
}

/**
 * The local work once save `job` is on the provider as `remoteRevision`, with `fig`, the bytes it
 * uploaded, when this attempt sent them.
 */
async function finishUpload(
  job: OutboxJob,
  location: StorageLocation,
  remoteRevision: string | null,
  fig?: Uint8Array
): Promise<void> {
  const store = getLocalCanvasStore()
  if (remoteRevision !== null) {
    // The copy's bytes are that revision now, unless a later save holds the copy.
    await store.updateMeta(job.canvasId, { remoteRevision }, { expectedRevision: job.revision })
  }
  await store.dropKeptSaves(job.canvasId, job.revision)
  // Only mark synced if still on this revision; a save set aside leaves the copy's own to upload.
  const latest = await store.getMeta(job.canvasId)
  if (latest && latest.revision === job.revision && !latest.tombstoned) {
    await store.updateMeta(
      job.canvasId,
      {
        syncStatus: 'synced',
        lastSyncedAt: new Date().toISOString(),
        lastSyncError: null
      },
      { expectedRevision: job.revision }
    )
    await evictLocalFigCache(new Set([job.canvasId]))
    emitStorageWorkspaceEvent({
      ...location,
      documentId: job.canvasId,
      kind: 'synced'
    })
    return
  }
  if (latest && fig && remoteRevision !== null)
    await takeOverDroppedCopy(job, latest, fig, remoteRevision)
}

/**
 * A copy that holds a save dropped from the queue, which nothing sends, takes what save `job` just
 * stored as `remoteRevision`, unless another save of the document still waits to upload. It keeps
 * the record of that upload, so saves made from `job` build on it.
 */
async function takeOverDroppedCopy(
  job: OutboxJob,
  copy: LocalCanvasMeta,
  fig: Uint8Array,
  remoteRevision: string
): Promise<void> {
  if (copy.tombstoned || copy.droppedRevision !== copy.revision) return
  const waiting = (await getOutbox().list()).some(
    (queued) =>
      queued.canvasId === job.canvasId && queued.type === 'putCanvas' && queued.id !== job.id
  )
  if (waiting) return
  const taken = await getLocalCanvasStore()
    .writeCanvas({
      ...storageLocationOf(copy),
      id: job.canvasId,
      name: copy.name,
      figBytes: fig,
      editedFrom: remoteRevision,
      syncStatus: 'synced',
      ifRevision: copy.revision
    })
    .catch((error: unknown) => {
      if (error instanceof LocalCopyChangedError) return null
      throw error
    })
  if (taken) {
    emitStorageWorkspaceEvent({
      ...storageLocationOf(copy),
      documentId: job.canvasId,
      kind: 'synced'
    })
  }
}

async function pumpOnce(): Promise<void> {
  const outbox = getOutbox()
  const jobs = await outbox.list()
  setPendingSyncCount(jobs.length)
  // Cleanup only, so a failure leaves it for the next pump and holds up no save; one that cannot
  // read its own bytes fails on its own.
  await pruneKeptSaves(getLocalCanvasStore(), outbox).catch((error: unknown) => {
    console.warn('[Storage sync] dropping saves kept aside failed:', error)
  })

  if (jobs.length === 0) {
    if (isOnline()) setSyncUI('idle')
    return
  }

  if (!isOnline()) {
    setSyncUI('offline')
    scheduleWake(5000)
    return
  }

  const now = Date.now()
  // A document's saves wait behind its earlier one, even when it waits for the person.
  const runnable = runnableJobs(jobs)
  // Single-flight globally for simplicity (large figs)
  const job = runnable.find((j) => j.nextAttemptAt <= now)
  if (!job) {
    // Nothing is due, so the state stays as the last job left it, such as a save waiting in Trash;
    // once only work waiting for the person is left, the queue has settled on those failures.
    if (runnable.every(isParkedJob) && syncUIState.value === 'syncing') setSyncUI('error')
    const delay = nextSyncWakeDelay(runnable, now)
    if (delay != null) scheduleWake(delay)
    return
  }
  setSyncUI('syncing')

  // Read before the job runs, so a failure is announced where the document is stored without
  // reading it again, as from a database that has gone away meanwhile.
  const document = await documentOf(job)
  try {
    await runJob(job, document)
    // Done, unless another window changed it meanwhile, as a replace rebases it: that runs next.
    await outbox.removeUnlessChanged(job.id, sameSave(job))
    // Said once the job left the queue too: a window following the upload reads the queue, and
    // one that heard the upload land while the job was still queued hears nothing else.
    announceChanged(job, document.location)
    const remaining = await outbox.list()
    setPendingSyncCount(remaining.length)
    if (remaining.length === 0) setSyncUI('idle')
    else scheduleWake(50)
  } catch (error) {
    await recordFailure(job, document.location, error)
  }
}

/** What a failed run of `job` leaves: when it runs again, or that it waits for the person. */
async function recordFailure(
  job: OutboxJob,
  location: StorageLocation,
  error: unknown
): Promise<void> {
  const { errorName, errorCode, retryable } = describeDiagnosticError(error)
  recordStorageFailure({
    operation: storageOperationForJob(job.type),
    errorName,
    errorCode,
    retryable
  })
  const message = errorMessage(error)
  if (error instanceof StorageRevisionConflictError) {
    // Both versions stay: the local bytes on this device, the newer one on the provider.
    // The job waits for the person to choose, and says so itself; other work carries on.
    const parked = await recordVerdict(job, {
      nextAttemptAt: PARKED_ATTEMPT_AT,
      conflict: { remoteRevision: error.currentRevision }
    })
    if (!parked) return
    // The job says it conflicts; a status that fails to update still lets the document say so.
    await getLocalCanvasStore()
      .updateMeta(job.canvasId, { lastSyncError: null })
      .catch(warnStatusWrite)
    announceChanged(job, location)
    scheduleWake(50)
    return
  }
  if (error instanceof StorageDocumentInTrashError) {
    // Saves wait for the person to restore the file and try again, which wakes parked work.
    if (!(await recordVerdict(job, { nextAttemptAt: PARKED_ATTEMPT_AT }))) return
    await getLocalCanvasStore()
      .updateMeta(
        job.canvasId,
        { syncStatus: 'trashed', lastSyncError: message },
        { unlessSyncedSince: job.revision }
      )
      .catch(warnStatusWrite)
    announceChanged(job, location)
    setSyncUI('error', message)
    // Other work carries on: the next pump finds the queue's next due job and wakes for it.
    scheduleWake(50)
    return
  }
  if (error instanceof StorageUnavailableError) {
    if (!(await recordVerdict(job, { nextAttemptAt: PARKED_ATTEMPT_AT }))) return
    // Parked until sign-in or settings are repaired; windows following the save hear it waits.
    announceChanged(job, location)
    setSyncUI('error', message)
    return
  }

  const attempts = job.attempts + 1
  const permanent = isPermanentError(error) || attempts >= MAX_ATTEMPTS
  console.warn('[Storage sync] job failed:', job.type, job.canvasId, message)

  if (permanent) {
    // Never discard a document mutation. Keep it durable until the user
    // repairs credentials/permissions and explicitly wakes synchronization.
    if (!(await recordVerdict(job, { attempts, nextAttemptAt: PARKED_ATTEMPT_AT }))) return
    await getLocalCanvasStore()
      .updateMeta(
        job.canvasId,
        { syncStatus: 'error', lastSyncError: message },
        { unlessSyncedSince: job.revision }
      )
      .catch(warnStatusWrite)
    announceChanged(job, location)
    setSyncUI('error', message.slice(0, 120))
    return
  }

  const retried = await recordVerdict(job, {
    attempts,
    nextAttemptAt: Date.now() + backoffMs(attempts)
  })
  if (!retried) return
  // Unless another window finished the same save once this one rescheduled it.
  await getLocalCanvasStore().updateMeta(
    job.canvasId,
    { syncStatus: 'pending', lastSyncError: message },
    { unlessSyncedSince: job.revision }
  )
  announceChanged(job, location)
  // Wake for the next ready job across the whole queue — not this job's
  // full backoff, which starved other jobs that were ready sooner.
  const all = runnableJobs(await getOutbox().list())
  const nextAt = minOf(all.map((j) => j.nextAttemptAt))
  scheduleWake(Math.max(250, nextAt - Date.now()))
}

/** Tells this window and the others that the document's state changed with `job`'s verdict. */
function announceChanged(job: OutboxJob, location: StorageLocation): void {
  emitStorageWorkspaceEvent({ ...location, documentId: job.canvasId, kind: 'changed' })
}

function warnStatusWrite(error: unknown) {
  console.warn('[Storage sync] updating the document status failed:', error)
}

/**
 * Records `verdict` on `job`, what its failed run decided, only over the job as it ran: one changed
 * since, as a replace rebased it or another window uploaded it, has the document's state that change
 * left, and the next pump looks at it again. Whether it was recorded, which the document's state
 * written for the verdict waits on.
 */
async function recordVerdict(job: OutboxJob, verdict: Partial<OutboxJob>): Promise<boolean> {
  const recorded = await getOutbox().update({ ...job, ...verdict }, unchanged(job))
  if (!recorded) scheduleWake(50)
  return recorded
}

function scheduleWake(ms: number) {
  if (wakeTimer != null) clearTimeout(wakeTimer)
  wakeTimer = setTimeout(() => {
    wakeTimer = null
    void kickSyncEngine()
  }, ms)
}

function ensureOnlineListeners() {
  if (onlineBound || !IS_BROWSER) return
  onlineBound = true
  window.addEventListener('online', () => {
    setSyncUI('syncing')
    void kickSyncEngine()
  })
  window.addEventListener('offline', () => {
    setSyncUI('offline')
  })
}

/** Each queue's conflicts from the previous release, moved onto its saves before it first runs. */
const adopted = new WeakMap<Outbox, Promise<void>>()

function adoptPreviousConflictsOnce(outbox: Outbox): Promise<void> {
  let adopting = adopted.get(outbox)
  if (!adopting) {
    adopting = adoptPreviousConflicts(getLocalCanvasStore(), outbox)
    adopted.set(outbox, adopting)
    // A failure is not kept: the next start moves what is left, and what moved stays moved.
    const failed = adopting
    void failed.catch(() => {
      if (adopted.get(outbox) === failed) adopted.delete(outbox)
    })
  }
  return adopting
}

/** Start or continue draining the outbox. Safe to call often. */
export async function kickSyncEngine(): Promise<void> {
  ensureOnlineListeners()
  if (pumping) return
  pumping = true
  let pumpFailed = false
  try {
    await adoptPreviousConflictsOnce(getOutbox())
    // Drain a few jobs per kick to avoid long tight loops blocking the tab.
    for (let i = 0; i < 3; i++) {
      const before = (await getOutbox().list()).length
      // In turn with other windows' engines, so no two send or record the same job at once; this
      // window waits for its turn once, however many kicks arrive meanwhile.
      await inEngineTurn(pumpOnce)
      const after = (await getOutbox().list()).length
      if (after === 0 || after >= before) break
    }
  } catch (error) {
    // Never let an escaped rejection strand the queue — retry shortly.
    pumpFailed = true
    console.warn('[Storage sync] pump failed:', error)
    scheduleWake(5000)
  } finally {
    pumping = false
  }
  // A wake or an enqueue's kick can land mid-pump and be swallowed by the pumping guard, so wake
  // for the queue's next deadline: soon for work already due, later for work on backoff.
  // (Skip offline — pumpOnce owns those wakes — and errors, which keep their
  // 5s backoff; re-waking would clobber it into a tight retry loop.)
  if (pumpFailed || !isOnline()) return
  const delay = nextSyncWakeDelay(runnableJobs(await getOutbox().list()))
  if (delay != null) scheduleWake(delay)
}

/** A save to upload: the local revision it wrote and what it was made from. */
export type PutCanvasInput = Pick<
  OutboxJob,
  'canvasId' | 'revision' | 'parentRevision' | 'baseRevision' | 'ancestorRevisions' | 'name'
>

/** Queues a save; returns it as queued, building on what a save it replaced did. */
export async function enqueuePutCanvas(input: PutCanvasInput): Promise<PutCanvasInput> {
  const job = await getOutbox().enqueue({ ...input, type: 'putCanvas' })
  void kickSyncEngine()
  return job
}

export async function enqueueDeleteCanvas(canvasId: string): Promise<void> {
  await getOutbox().enqueue({ canvasId, type: 'deleteCanvas', revision: 0 })
  void kickSyncEngine()
}

/** Whether a queued job is still `job` as it was read, so a write made from that read stands. */
function unchanged(job: OutboxJob): (queued: OutboxJob) => boolean {
  return (queued) => isEqual(queued, job)
}

/** What decides when a job runs, which is not part of the save it uploads. */
const SCHEDULING = ['attempts', 'nextAttemptAt'] as const

/**
 * Whether a queued job is still the save `job` is: the same content, built on the same revision,
 * with the same conflict, as a replace changes them. When it runs next, as Retry reschedules it,
 * is not what was uploaded.
 */
function sameSave(job: OutboxJob): (queued: OutboxJob) => boolean {
  const save = omit(job, SCHEDULING)
  return (queued) => isEqual(omit(queued, SCHEDULING), save)
}

/** Retry durable work immediately after storage settings or credentials change. */
export async function resumeStorageSync(): Promise<void> {
  const outbox = getOutbox()
  const jobs = await outbox.list()
  const now = Date.now()
  // Each as it was read: one changed since, as a replace rebases it, is scheduled by that change.
  await Promise.all(
    jobs.map((job) => outbox.update({ ...job, nextAttemptAt: now }, unchanged(job)))
  )
  if (jobs.length > 0) setSyncUI('syncing')
  void kickSyncEngine()
}

/** After credentials cleared — drop local mirror + outbox (optional safety). */
export async function clearStorageLocalMirror(): Promise<void> {
  await getLocalCanvasStore().clearAll()
  await getOutbox().clear()
  setPendingSyncCount(0)
  setSyncUI('idle')
}
