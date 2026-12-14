import { createStorageAdapter, storageLocationOf } from '@/app/integrations/storage'
import { createCanvasId } from '@/app/storage/id'
import { getLocalCanvasStore } from '@/app/storage/local-store'
import { kickSyncEngine } from '@/app/storage/sync/engine'
import { getOutbox } from '@/app/storage/sync/outbox'
import {
  persistStorageCanvasLocally,
  seedStorageCanvasFromRemote
} from '@/app/storage/sync/persist'
import { queuedSaves, readQueuedSave } from '@/app/storage/sync/queued'
import type { StorageContentWithBase } from '@/app/storage/sync/types'
import { emitStorageWorkspaceEvent } from '@/app/storage/workspace/events'

/**
 * Ways out of a conflict, where this device holds edits made from a revision the provider has
 * since replaced. Until one runs, both versions are kept: the local bytes here and the newer
 * revision on the provider.
 */

async function conflictedCanvas(canvasId: string) {
  const store = getLocalCanvasStore()
  const meta = await store.getMeta(canvasId)
  if (meta?.syncStatus !== 'conflict') {
    throw new Error('This document has no conflict to resolve')
  }
  return { store, meta }
}

/** Drops a document's queued uploads and the saves kept for them, for edits kept elsewhere. */
export async function dropCanvasUploads(canvasId: string): Promise<void> {
  const outbox = getOutbox()
  const jobs = await outbox.list()
  await Promise.all(
    jobs
      .filter((job) => job.canvasId === canvasId && job.type !== 'deleteCanvas')
      .map((job) => outbox.remove(job.id))
  )
  await getLocalCanvasStore().dropKeptSaves(canvasId)
}

/**
 * Discards the conflicting edits and takes the provider's newer revision, which the tab that
 * shows it then saves on. A save another window made after them from other content stays in the
 * copy and uploads next.
 */
export async function takeStoredVersion(canvasId: string): Promise<StorageContentWithBase> {
  const { store, meta } = await conflictedCanvas(canvasId)
  const saves = await queuedSaves(getOutbox(), canvasId)
  const conflicting = saves.at(0)
  if (!conflicting || saves.length === 1) return adoptStoredVersion(canvasId)
  const location = storageLocationOf(meta)
  const content = await createStorageAdapter(location).getDocument(canvasId)
  await getOutbox().remove(conflicting.id)
  await store.dropKeptSaves(canvasId, conflicting.revision)
  // The copy keeps the later save, which uploads next; the stored version goes to the tab alone.
  await store.updateMeta(canvasId, {
    syncStatus: 'pending',
    conflictRevision: null,
    lastSyncError: null
  })
  emitStorageWorkspaceEvent({ ...location, documentId: canvasId, kind: 'changed' })
  void kickSyncEngine()
  return { bytes: content.bytes, base: { localRevision: null, remoteRevision: content.revision } }
}

/**
 * Makes the provider's current revision this device's copy, dropping queued uploads, as after
 * the document was restored to a version elsewhere. Returns the bytes, which another tab of the
 * document may overwrite in the local copy at any moment, and the revision they are.
 */
export async function adoptStoredVersion(canvasId: string): Promise<StorageContentWithBase> {
  const meta = await getLocalCanvasStore().getMeta(canvasId)
  if (!meta) throw new Error('This device has no copy of the document')
  const location = storageLocationOf(meta)
  const content = await createStorageAdapter(location).getDocument(canvasId)
  await dropCanvasUploads(canvasId)
  const localRevision = await seedStorageCanvasFromRemote({
    ...location,
    canvasId,
    name: meta.name,
    updatedAt: new Date().toISOString(),
    figBytes: content.bytes,
    remoteRevision: content.revision
  })
  emitStorageWorkspaceEvent({ ...location, documentId: canvasId, kind: 'changed' })
  return { bytes: content.bytes, base: { localRevision, remoteRevision: content.revision } }
}

/**
 * Saves this device's edits as a new document beside the original, then takes the provider's
 * revision for the original. Returns the copy's ID.
 */
export async function keepBothVersions(canvasId: string, copyName: string): Promise<string> {
  const { store, meta } = await conflictedCanvas(canvasId)
  // The save that conflicted, which another window's later save may have set aside.
  const conflicting = (await queuedSaves(getOutbox(), canvasId)).at(0)
  const local = conflicting
    ? (await readQueuedSave(store, canvasId, conflicting.revision))?.fig
    : await store.readFig(canvasId)
  if (!local?.byteLength) throw new Error('This device no longer has its version of the document')
  const copyId = createCanvasId()
  await persistStorageCanvasLocally({
    ...storageLocationOf(meta),
    canvasId: copyId,
    name: copyName,
    figBytes: local
  })
  await takeStoredVersion(canvasId)
  return copyId
}

/** Uploads this device's edits over the provider's newer revision. */
export async function replaceStoredVersion(canvasId: string): Promise<void> {
  const { store, meta } = await conflictedCanvas(canvasId)
  // Replacing builds on the provider's newest revision; a conflict that couldn't name it is
  // looked up first, or the upload would build on the old base and conflict again.
  const newest =
    meta.conflictRevision ??
    (await createStorageAdapter(storageLocationOf(meta)).listDocuments()).find(
      (document) => document.id === canvasId
    )?.revision
  const baseRevision = newest ?? meta.remoteRevision ?? null
  const outbox = getOutbox()
  // Only the save that conflicted replaces it; a later one made from other content still
  // conflicts in turn with what this upload stores.
  const conflicting = (await queuedSaves(outbox, canvasId)).at(0)
  await store.updateMeta(canvasId, {
    syncStatus: 'pending',
    // The copy's bytes now build on that revision, when they are the save that conflicted.
    ...((!conflicting || conflicting.revision === meta.revision) && {
      remoteRevision: baseRevision
    }),
    conflictRevision: null,
    lastSyncError: null
  })
  // It builds on that revision alone, whatever an earlier save of its own uploaded as.
  const rebased = { parentRevision: null, ancestorRevisions: [], baseRevision }
  if (conflicting) {
    await outbox.update({ ...conflicting, ...rebased, nextAttemptAt: Date.now() })
  } else {
    await outbox.enqueue({ canvasId, type: 'putCanvas', revision: meta.revision, ...rebased })
  }
  emitStorageWorkspaceEvent({ ...storageLocationOf(meta), documentId: canvasId, kind: 'changed' })
  void kickSyncEngine()
}
