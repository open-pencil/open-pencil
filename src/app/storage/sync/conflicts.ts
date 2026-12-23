import { createDeferred } from '@open-pencil/std/async'

import { createStorageAdapter, storageLocationOf } from '@/app/integrations/storage'
import { createCanvasId } from '@/app/storage/id'
import {
  getLocalCanvasStore,
  type LocalCanvasMeta,
  type LocalCanvasStore
} from '@/app/storage/local-store'
import { kickSyncEngine } from '@/app/storage/sync/engine'
import { getOutbox, type Outbox } from '@/app/storage/sync/outbox'
import {
  persistStorageCanvasLocally,
  seedStorageCanvasFromRemote
} from '@/app/storage/sync/persist'
import { queuedSaves, readQueuedSave } from '@/app/storage/sync/queued'
import { inEngineTurn } from '@/app/storage/sync/turns'
import {
  isParkedJob,
  runnableJobs,
  type OutboxJob,
  type RoomSaveMark,
  type StorageConflict,
  type StorageContentWithBase,
  type StorageSaveBase
} from '@/app/storage/sync/types'
import { emitStorageWorkspaceEvent } from '@/app/storage/workspace/events'

/**
 * Ways out of a conflict, where this device holds edits made from a revision the provider has
 * since replaced. Until one runs, both versions are kept: the local bytes here and the newer
 * revision on the provider.
 */

/**
 * The conflict a choice was offered for is resolved, or another save conflicts in its place.
 * `keptCopy` is the document keeping both made before the original refused, which stays.
 */
export class StorageConflictChangedError extends Error {
  readonly keptCopy: { id: string; name: string } | null

  constructor(canvasId: string, keptCopy: { id: string; name: string } | null = null) {
    super(`The conflict of ${canvasId} changed`)
    this.name = 'StorageConflictChangedError'
    this.keptCopy = keptCopy
  }
}

type ConflictedCanvas = NonNullable<Awaited<ReturnType<typeof currentConflict>>>

/**
 * The document's conflict as it stands: its first queued save, parked on a conflict, which the
 * job records itself, so no write to the document's state can hide it.
 */
async function currentConflict(canvasId: string) {
  const conflicting = (await queuedSaves(getOutbox(), canvasId)).at(0)
  if (!conflicting?.conflict) return null
  const store = getLocalCanvasStore()
  const meta = await store.getMeta(canvasId)
  if (!meta) return null
  const conflict: StorageConflict = {
    revision: conflicting.revision,
    conflictRevision: conflicting.conflict.remoteRevision
  }
  return { store, meta, conflicting, conflict }
}

/** The documents whose first queued save waits on a conflict, for lists of many. */
export async function readConflictedDocuments(): Promise<ReadonlySet<string>> {
  const first = new Map<string, OutboxJob>()
  for (const job of await getOutbox().list()) {
    if (job.type !== 'putCanvas') continue
    const earlier = first.get(job.canvasId)
    if (!earlier || job.revision < earlier.revision) first.set(job.canvasId, job)
  }
  return new Set([...first].filter(([, job]) => job.conflict).map(([id]) => id))
}

/** The conflict a choice for the document is offered for, or null when it has none. */
export async function readStorageConflict(canvasId: string): Promise<StorageConflict | null> {
  return (await currentConflict(canvasId))?.conflict ?? null
}

/**
 * The document's conflict when the save it is of was made in a room, with that room and the
 * room's edits the save holds; null when it has none, or its save is no room's.
 */
export async function readRoomSaveConflict(
  canvasId: string
): Promise<{ conflict: StorageConflict; room: RoomSaveMark } | null> {
  const current = await currentConflict(canvasId)
  const room = current?.conflicting.room
  return current && room ? { conflict: current.conflict, room } : null
}

/** The document's conflict, when it is still `expected`, the one the choice was offered for. */
async function conflictedCanvas(canvasId: string, expected: StorageConflict) {
  const current = await currentConflict(canvasId)
  if (
    current?.conflict.revision !== expected.revision ||
    current.conflict.conflictRevision !== expected.conflictRevision
  ) {
    throw new StorageConflictChangedError(canvasId)
  }
  return current
}

/**
 * Drops the queued uploads of a document's saves `revisions`, and what was kept of them, for edits
 * kept elsewhere; other saves of the document stay and upload in turn.
 */
export async function dropCanvasSaves(canvasId: string, revisions: ReadonlySet<number>) {
  if (revisions.size === 0) return
  const store = getLocalCanvasStore()
  // The kept saves go first: a job left without its save is dropped when it runs, while a kept
  // save left without its job would wait for one.
  for (const revision of revisions) await store.dropKeptSaves(canvasId, revision)
  const outbox = getOutbox()
  for (const job of await queuedSaves(outbox, canvasId)) {
    if (revisions.has(job.revision)) await outbox.remove(job.id)
  }
  // A save that waited behind one dropped, as behind a conflict, has no wake of its own coming.
  void kickSyncEngine()
}

/**
 * Writes the provider's `content` as the document's copy, unless a save still waits to upload,
 * and only over the copy as `meta` read it: a save made since keeps it. Returns the copy's
 * revision that holds the content, or null when the copy keeps a save.
 */
async function seedUnlessWaiting(
  meta: LocalCanvasMeta,
  content: { bytes: Uint8Array; revision: string | null },
  ifRevision = meta.revision,
  unlessSyncedSince?: number
): Promise<number | null> {
  if ((await queuedSaves(getOutbox(), meta.id)).length > 0) return null
  return seedOver(meta, content, ifRevision, unlessSyncedSince)
}

/** Writes the provider's `content` as the document's copy, only over the copy as `meta` read it. */
function seedOver(
  meta: LocalCanvasMeta,
  content: { bytes: Uint8Array; revision: string | null },
  ifRevision = meta.revision,
  unlessSyncedSince?: number
): Promise<number | null> {
  return seedStorageCanvasFromRemote({
    ...storageLocationOf(meta),
    canvasId: meta.id,
    name: meta.name,
    updatedAt: new Date().toISOString(),
    figBytes: content.bytes,
    remoteRevision: content.revision,
    ifRevision,
    unlessSyncedSince
  })
}

/**
 * The copy's revision the stored version may be written over in place of `conflicting`: refused
 * while the copy holds a newer save that is neither queued nor settled, one a tab wrote and has
 * yet to queue, or one synced as other than the `stored` version being taken, as a later save that
 * uploaded meanwhile. A copy the provider's bytes were written to, as by an earlier take, is synced
 * as that revision.
 */
async function revisionToTakeOver(
  store: LocalCanvasStore,
  outbox: Outbox,
  conflicting: OutboxJob,
  stored?: { revision: string | null }
): Promise<number | undefined> {
  // The copy first, then the queue: a save queued in between is then seen queued.
  const copy = await store.getMeta(conflicting.canvasId)
  if (!copy || copy.revision <= conflicting.revision) return copy?.revision
  if (copy.syncedRevision === copy.revision) {
    // Already the stored version, as an earlier take left it; a later save that uploaded is not
    // to be taken back to what was downloaded.
    if (!stored || copy.syncedRemoteRevision === stored.revision) return copy.revision
    throw new StorageConflictChangedError(conflicting.canvasId)
  }
  const queued = await queuedSaves(outbox, conflicting.canvasId)
  if (queued.some((job) => job.revision === copy.revision)) return copy.revision
  throw new StorageConflictChangedError(conflicting.canvasId)
}

/**
 * Discards the conflicting save and takes the provider's newer revision, which the tab that
 * shows it then saves on. Saves another window made from other content, before or while this
 * runs, stay and upload in turn; otherwise the copy becomes the stored version.
 */
export async function takeStoredVersion(
  canvasId: string,
  conflict: StorageConflict
): Promise<StorageContentWithBase> {
  // Taken before the download: a save made from it meanwhile replaces it, and uploads in turn.
  const conflicted = await conflictedCanvas(canvasId, conflict)
  return takeStoredOver(conflicted, conflicted.conflicting)
}

/**
 * Takes the provider's revision over `conflicting`, the save the conflict was found on. A save
 * made meanwhile stays queued, and the copy with it.
 */
async function takeStoredOver(
  { store, meta, conflict }: ConflictedCanvas,
  conflicting: OutboxJob
): Promise<StorageContentWithBase> {
  const canvasId = meta.id
  const location = storageLocationOf(meta)
  const outbox = getOutbox()
  const content = await createStorageAdapter(location).getDocument(canvasId)
  // A save written over the copy and not queued yet, as one made from the conflicting save is for
  // a moment, would be lost under the stored version: the choice is offered again once it is
  // queued, when it has taken the conflicting save's place and conflicts itself. The stored
  // version goes only over the copy as checked, so a save written after the check stays too.
  const checked = (await revisionToTakeOver(store, outbox, conflicting, content)) ?? meta.revision
  // Only while it still waits on that conflict: replaced with meanwhile, its upload goes ahead.
  // A save made from it that took its place stays, and conflicts in turn.
  const stillConflicted = (job: OutboxJob) =>
    job.conflict !== undefined && job.conflict.remoteRevision === conflict.conflictRevision
  if (!(await outbox.removeUnlessChanged(conflicting.id, stillConflicted))) {
    throw new StorageConflictChangedError(canvasId)
  }
  // Gone because it uploaded, as a replace finished meanwhile, the server holds it, not what was
  // downloaded: only an upload of that save makes it the copy's synced revision.
  if ((await store.getMeta(canvasId))?.syncedRevision === conflicting.revision) {
    throw new StorageConflictChangedError(canvasId)
  }
  await store.dropKeptSaves(canvasId, conflicting.revision)
  // Written only over the copy as checked, and only while it has not uploaded since: a later save
  // of the copy, queued when it was checked, may upload before the write, and the server then
  // holds it rather than what was downloaded. Its upload is recorded with the write's own check.
  // A copy synced as the stored version already, as a restore leaves it over a room's save while
  // another save waits behind, holds what was downloaded, and is not written again.
  const copy = await store.getMeta(canvasId)
  const alreadyStored =
    copy?.revision === checked &&
    copy.syncedRevision === checked &&
    copy.syncedRemoteRevision === content.revision
  const localRevision = alreadyStored
    ? checked
    : await seedUnlessWaiting(meta, content, checked, checked)
  if (localRevision === null && (await store.getMeta(canvasId))?.revision === checked) {
    if ((await queuedSaves(outbox, canvasId)).length === 0) {
      throw new StorageConflictChangedError(canvasId)
    }
  }
  // A save made over the discarded one while the copy still held it, as while the stored
  // version was written, set it aside again; once the copy holds neither, nothing keeps it.
  await store.dropKeptSaves(canvasId, conflicting.revision)
  // A save made since decides the state, as the queue holds it now: one waiting to upload is
  // pending, while one parked in turn, which records a conflict itself, or one that uploaded
  // already keeps the state it left.
  const next = localRevision === null ? (await queuedSaves(outbox, canvasId)).at(0) : undefined
  if (next && !isParkedJob(next)) {
    // Unless it has uploaded since that read: it left the copy synced, and no job is left.
    await store.updateMeta(
      canvasId,
      { syncStatus: 'pending', lastSyncError: null },
      { unlessSyncedSince: next.revision }
    )
  }
  emitStorageWorkspaceEvent({ ...location, documentId: canvasId, kind: 'changed' })
  void kickSyncEngine()
  return { bytes: content.bytes, base: { localRevision, remoteRevision: content.revision } }
}

/** How many times a restore lets uploads that wait settle before it gives up on them. */
const RESTORE_SETTLE_ROUNDS = 3

/**
 * A restore found a save made outside the room still uploading, after letting uploads settle, and
 * took nothing: the server's revision would move past what it downloads. A later restore takes it.
 */
export class RestoreUnsettledError extends Error {
  constructor(canvasId: string) {
    super(`The restore of ${canvasId} cannot settle while a save is still uploading`)
    this.name = 'RestoreUnsettledError'
  }
}

/**
 * Whether a save of the document other than the room's `roomSaves` could still upload on its own:
 * the first of them, unless it waits for the person, as a conflict does.
 */
async function waitsToUpload(canvasId: string, roomSaves: ReadonlySet<number>): Promise<boolean> {
  const others = (await queuedSaves(getOutbox(), canvasId)).filter(
    (job) => !roomSaves.has(job.revision)
  )
  const first = runnableJobs(others).at(0)
  return first !== undefined && !isParkedJob(first)
}

/**
 * Makes the provider's current revision this device's copy, as after the document was restored to
 * a version elsewhere, dropping the room's own queued saves `roomSaves`, whose edits the room
 * leaves behind. A save made outside the room that waits for the person stays queued, and the copy
 * with it, and conflicts in turn with the restored revision; one that could still upload is let
 * upload first, so the copy takes what the server holds once it has. Returns the bytes, which
 * another tab of the document may overwrite in the local copy at any moment, and the revision they
 * are. Refuses with `RestoreUnsettledError`, taking nothing, while such a save keeps waiting.
 */
export async function adoptStoredVersion(
  canvasId: string,
  roomSaves: ReadonlySet<number>
): Promise<StorageContentWithBase> {
  const store = getLocalCanvasStore()
  for (let round = 0; round < RESTORE_SETTLE_ROUNDS; round++) {
    // Uploads that wait go first, outside the engines' turn, which their pumps take.
    await kickSyncEngine()
    const adopted = createDeferred<StorageContentWithBase | null>()
    // In the engines' turn, as an upload is, in every window: no save is sent or recorded between
    // the check, the download, and the copy taking it.
    await inEngineTurn(async () => {
      if (await waitsToUpload(canvasId, roomSaves)) {
        adopted.resolve(null)
        return
      }
      const meta = await store.getMeta(canvasId)
      if (!meta) throw new Error('This device has no copy of the document')
      const location = storageLocationOf(meta)
      const content = await createStorageAdapter(location).getDocument(canvasId)
      await dropCanvasSaves(canvasId, roomSaves)
      // A room's save the copy holds goes with the room, even while a save made outside it waits
      // for the person: the copy is the restored version then, not a save nothing sends.
      const copy = await store.getMeta(canvasId)
      const localRevision =
        copy && roomSaves.has(copy.revision)
          ? await seedOver(copy, content)
          : await seedUnlessWaiting(meta, content)
      emitStorageWorkspaceEvent({ ...location, documentId: canvasId, kind: 'changed' })
      adopted.resolve({
        bytes: content.bytes,
        base: { localRevision, remoteRevision: content.revision }
      })
    })
    const result = await adopted.promise
    if (result) return result
  }
  throw new RestoreUnsettledError(canvasId)
}

/**
 * Saves the conflicting edits as a new document beside the original, then takes the provider's
 * revision for the original. Returns the copy's ID, the local revision of the save it holds,
 * which may be another window's, and the base the copy's saves build on.
 */
export async function keepBothVersions(
  canvasId: string,
  copyName: string,
  conflict: StorageConflict
): Promise<{ id: string; savedRevision: number; base: StorageSaveBase }> {
  // The save that conflicted, which another window's later save may have set aside. The copy
  // holds it and the stored version is taken over it, even when a save made from it meanwhile
  // replaced it in the queue, which then uploads and conflicts in turn.
  const conflicted = await conflictedCanvas(canvasId, conflict)
  const { store, meta, conflicting } = conflicted
  // A save made from it and written over the copy, not queued yet, holds its edits by now.
  await revisionToTakeOver(store, getOutbox(), conflicting)
  const local = (await readQueuedSave(store, canvasId, conflicting.revision))?.fig
  if (!local?.byteLength) throw new Error('This device no longer has its version of the document')
  const copyId = createCanvasId()
  const { base } = await persistStorageCanvasLocally({
    ...storageLocationOf(meta),
    canvasId: copyId,
    name: copyName,
    figBytes: local
  })
  try {
    await takeStoredOver(conflicted, conflicting)
  } catch (error) {
    // The copy is made and stays; the person is told it exists.
    if (error instanceof StorageConflictChangedError) {
      throw new StorageConflictChangedError(canvasId, { id: copyId, name: copyName })
    }
    throw error
  }
  return { id: copyId, savedRevision: conflicted.conflict.revision, base }
}

/** Uploads the save that conflicted over the provider's newer revision. */
export async function replaceStoredVersion(
  canvasId: string,
  conflict: StorageConflict
): Promise<void> {
  // Only the save that conflicted replaces it; a later one made from other content still
  // conflicts in turn with what this upload stores.
  const checked = await conflictedCanvas(canvasId, conflict)
  // Replacing builds on the provider's newest revision; a conflict that couldn't name it is
  // looked up first, or the upload would build on the old base and conflict again.
  const named = checked.conflict.conflictRevision
  const newest =
    named ??
    (await createStorageAdapter(storageLocationOf(checked.meta)).listDocuments()).find(
      (document) => document.id === canvasId
    )?.revision
  // The lookup waits on the server, while a newer save may conflict or another window resolve.
  const { store, meta, conflicting } =
    named === null ? await conflictedCanvas(canvasId, conflict) : checked
  const baseRevision = newest ?? meta.remoteRevision ?? null
  const outbox = getOutbox()
  // Only over the copy as it was checked: another window taking the stored version or keeping both
  // meanwhile rewrote it, and its state stands. Nor once the save uploaded, or a later one did,
  // as another window's replace of the same conflict finished meanwhile: the copy is synced as
  // that upload left it.
  // Until then the two write the same, and the upload, landing after, sets what it became.
  await store.updateMeta(
    canvasId,
    { syncStatus: 'pending', lastSyncError: null },
    { expectedRevision: meta.revision, unlessSyncedSince: conflicting.revision }
  )
  // The copy's bytes now build on that revision, while they are the save that conflicted.
  await store.updateMeta(
    canvasId,
    { remoteRevision: baseRevision },
    { expectedRevision: conflicting.revision, unlessSyncedSince: conflicting.revision }
  )
  // It builds on that revision alone, whatever an earlier save of its own uploaded as, and no
  // longer waits on the conflict. A save made from it that replaced it meanwhile builds on what
  // it was made on, and conflicts in turn.
  const rebased = { parentRevision: null, ancestorRevisions: [], baseRevision, conflict: undefined }
  // Only while it still waits on the conflict offered: rebased and conflicting again since, it
  // waits on a newer one.
  const stillOffered = (queued: OutboxJob) =>
    queued.conflict !== undefined && queued.conflict.remoteRevision === conflict.conflictRevision
  const next = { ...conflicting, ...rebased, nextAttemptAt: Date.now() }
  if (!(await outbox.update(next, stillOffered))) {
    throw new StorageConflictChangedError(canvasId)
  }
  emitStorageWorkspaceEvent({ ...storageLocationOf(meta), documentId: canvasId, kind: 'changed' })
  void kickSyncEngine()
}
