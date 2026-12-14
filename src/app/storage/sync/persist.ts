import { extractFigThumbnailFromReader } from '@open-pencil/fig'

import { storageLocationOf } from '@/app/integrations/storage/location'
import type { StorageLocation } from '@/app/integrations/storage/types'
import { evictLocalFigCache } from '@/app/storage/cache-eviction'
import { getLocalCanvasStore } from '@/app/storage/local-store'
import { LocalCopyChangedError } from '@/app/storage/local-store/meta'
import type { LocalCanvasStore } from '@/app/storage/local-store/store'
import { remoteBaseOf } from '@/app/storage/sync/base'
import { enqueuePutCanvas, type PutCanvasInput } from '@/app/storage/sync/engine'
import { getOutbox, type Outbox } from '@/app/storage/sync/outbox'
import { queuedSaves } from '@/app/storage/sync/queued'
import { isParkedJob, type StorageSaveBase } from '@/app/storage/sync/types'
import { emitStorageWorkspaceEvent } from '@/app/storage/workspace/events'

export type StoragePersistenceDependencies = {
  store: LocalCanvasStore
  /** The queue saves wait in; the app's own unless a test stands in. */
  outbox?: Outbox
  /** Queues the save and returns it as queued, building on what a save it replaced did. */
  enqueueCanvas(job: PutCanvasInput): Promise<PutCanvasInput>
}

export type PersistStorageCanvasOptions = StorageLocation & {
  canvasId: string
  name: string
  /** The `.fig`; a save hands over a Blob, which is stored without being read whole. */
  figBytes: Uint8Array | Blob
  /** The cover the save drew, for a provider that shows one; syncing sends it with the file. */
  coverBytes?: Uint8Array | null
  /**
   * What the saving tab's content was made from: its last save or what it opened. Without one, the
   * content is taken to build on what the local copy holds, as a document's first save does.
   */
  base?: StorageSaveBase | null
}

/** The preview a `.fig` carries, read in place. */
function figThumbnail(fig: Uint8Array | Blob): Promise<Uint8Array | null> {
  return extractFigThumbnailFromReader(
    fig instanceof Blob
      ? {
          size: fig.size,
          read: async (start, endExclusive) =>
            new Uint8Array(await fig.slice(start, endExclusive).arrayBuffer())
        }
      : {
          size: fig.byteLength,
          read: async (start, endExclusive) => fig.subarray(start, endExclusive)
        }
  )
}

/**
 * Write locally before scheduling remote synchronization. Returns the base the tab's next save
 * builds on: this save, on the provider revision it builds on.
 */
export async function persistStorageCanvasLocally(
  options: PersistStorageCanvasOptions,
  dependencies?: StoragePersistenceDependencies
): Promise<{ revision: number; base: StorageSaveBase }> {
  const runtime = dependencies ?? {
    store: getLocalCanvasStore(),
    enqueueCanvas: enqueuePutCanvas
  }
  const thumbnailBytes = await figThumbnail(options.figBytes)
  const copy = await runtime.store.getMeta(options.canvasId)
  const base = options.base ?? {
    localRevision: copy?.revision ?? null,
    remoteRevision: copy?.remoteRevision ?? null
  }
  const baseRevision = remoteBaseOf(base, copy)
  // A save the copy holds that has not uploaded, made in another window from other content, is
  // set aside to upload in turn, so this one never discards it.
  if (
    copy?.hasFig &&
    copy.syncStatus !== 'synced' &&
    copy.syncedRevision !== copy.revision &&
    base.localRevision !== copy.revision
  ) {
    await runtime.store.keepSave(options.canvasId, copy.revision)
  }
  // A save waiting on the person in front of this one, such as a conflict, still waits: this save
  // replaces it only when made from it.
  const waiting = (await queuedSaves(runtime.outbox ?? getOutbox(), options.canvasId)).at(0)
  const stillWaiting =
    copy !== null &&
    waiting !== undefined &&
    isParkedJob(waiting) &&
    waiting.revision !== base.localRevision &&
    copy.syncStatus !== 'synced'
  const metadata = await runtime.store.writeCanvas({
    id: options.canvasId,
    providerId: options.providerId,
    profileId: options.profileId,
    containerId: options.containerId,
    name: options.name,
    figBytes: options.figBytes,
    thumbBytes: thumbnailBytes,
    coverBytes: options.coverBytes,
    syncStatus: stillWaiting ? copy.syncStatus : 'pending',
    editedFrom: baseRevision
  })
  const queued = await runtime.enqueueCanvas({
    canvasId: options.canvasId,
    revision: metadata.revision,
    parentRevision: base.localRevision,
    baseRevision
  })
  // Replacing the queued save it was made from, it builds on what that one did.
  const builtOn = queued.baseRevision ?? null
  if (builtOn !== baseRevision) {
    await runtime.store.updateMeta(
      options.canvasId,
      { remoteRevision: builtOn },
      { expectedRevision: metadata.revision }
    )
  }
  // This save replaces the one it was made from in the queue, so what was set aside of it goes.
  if (base.localRevision !== null && base.localRevision !== copy?.revision) {
    await runtime.store.dropKeptSaves(options.canvasId, base.localRevision)
  }
  emitStorageWorkspaceEvent({
    ...storageLocationOf(options),
    documentId: options.canvasId,
    kind: 'changed'
  })
  return {
    revision: metadata.revision,
    base: { localRevision: metadata.revision, remoteRevision: builtOn }
  }
}

export type SeedStorageCanvasOptions = StorageLocation & {
  canvasId: string
  name: string
  updatedAt: string
  figBytes: Uint8Array
  thumbnailBytes?: Uint8Array | null
  markSynced?: boolean
  /** The provider revision the bytes are, so later uploads build on it. */
  remoteRevision?: string | null
  /** Writes only over this revision of the copy; a copy saved over since stays. */
  ifRevision?: number
}

/**
 * Writes provider bytes as this device's copy; returns the copy's revision that holds them, or
 * null when the copy moved on from `ifRevision` and stays.
 */
export async function seedStorageCanvasFromRemote(
  options: SeedStorageCanvasOptions
): Promise<number | null> {
  const written = await getLocalCanvasStore()
    .writeCanvas({
      id: options.canvasId,
      providerId: options.providerId,
      profileId: options.profileId,
      containerId: options.containerId,
      name: options.name,
      updatedAt: options.updatedAt,
      remoteRevision: options.remoteRevision ?? null,
      figBytes: options.figBytes,
      // Home shows the preview from the local copy, so a downloaded document brings its own.
      thumbBytes: options.thumbnailBytes ?? (await figThumbnail(options.figBytes)),
      syncStatus: options.markSynced === false ? 'pending' : 'synced',
      ifRevision: options.ifRevision
    })
    .catch((error: unknown) => {
      if (error instanceof LocalCopyChangedError) return null
      throw error
    })
  if (!written) return null
  const { revision } = written
  if (options.markSynced === false) return revision
  await getLocalCanvasStore().updateMeta(options.canvasId, {
    lastSyncedAt: options.updatedAt || new Date().toISOString(),
    syncStatus: 'synced',
    lastSyncError: null
  })
  await evictLocalFigCache(new Set([options.canvasId]))
  return revision
}
