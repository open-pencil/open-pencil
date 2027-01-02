import { extractFigThumbnailFromReader } from '@open-pencil/fig'

import { storageLocationOf } from '@/app/integrations/storage/location'
import type { StorageLayerStatus, StorageLocation } from '@/app/integrations/storage/types'
import { evictLocalFigCache } from '@/app/storage/cache-eviction'
import { getLocalCanvasStore } from '@/app/storage/local-store'
import { LocalCopyChangedError } from '@/app/storage/local-store/meta'
import type { LocalCanvasStore } from '@/app/storage/local-store/store'
import type { LocalCanvasMeta, LocalSyncStatus } from '@/app/storage/local-store/types'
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
  /** The layers with a status in the file, for a provider that reports them; syncing sends them with it. */
  statuses?: StorageLayerStatus[]
  /**
   * What the saving tab's content was made from: its last save or what it opened. Without one, the
   * content is taken to build on what the local copy holds, as a document's first save does.
   */
  base?: StorageSaveBase | null
  /** The room the save was written for, which the base it leaves names; none for no room. */
  roomId?: string | null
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
 * Whether the copy holds a save that has not uploaded and that a save made from `base` was not
 * made from: another window's, which is set aside to upload in turn, so this save never discards
 * it.
 */
function holdsOtherUnsentSave(
  copy: LocalCanvasMeta | null,
  base: StorageSaveBase
): copy is LocalCanvasMeta {
  return (
    copy !== null &&
    copy.hasFig &&
    copy.syncStatus !== 'synced' &&
    copy.syncedRevision !== copy.revision &&
    base.localRevision !== copy.revision
  )
}

/**
 * The save outside the room that one written for room `roomId` was made from, or null for none. It
 * is not the room's to replace, drop, or settle, as one the tab made before the room took its
 * document: it uploads or waits for the person in turn, and the room's save builds on its upload.
 */
function saveOutsideRoom(base: StorageSaveBase, roomId: string | null | undefined): number | null {
  return roomId && base.roomId !== roomId ? base.localRevision : null
}

/**
 * The copy's status once a save made from `base` is in: pending, unless a save waiting on the
 * person in front of it, as in the provider's Trash, still waits, which it replaces only when made
 * from it. A conflict in front is the parked save's own, which no status hides.
 */
async function statusAfterSave(
  outbox: Outbox,
  canvasId: string,
  copy: LocalCanvasMeta | null,
  base: StorageSaveBase
): Promise<LocalSyncStatus> {
  const waiting = (await queuedSaves(outbox, canvasId)).at(0)
  const stillWaiting =
    waiting !== undefined && isParkedJob(waiting) && waiting.revision !== base.localRevision
  return stillWaiting && copy && copy.syncStatus !== 'synced' ? copy.syncStatus : 'pending'
}

/**
 * Writes the save over the copy as it was read: what the copy held is set aside first when it is
 * another window's unsent save, and a save that went in meanwhile is read again and decided on,
 * so none is overwritten without being kept.
 */
async function writeOverCopy(
  options: PersistStorageCanvasOptions,
  store: LocalCanvasStore,
  outbox: Outbox,
  thumbBytes: Uint8Array | null
) {
  for (;;) {
    const copy = await store.getMeta(options.canvasId)
    const madeFrom = options.base ?? {
      localRevision: copy?.revision ?? null,
      remoteRevision: copy?.remoteRevision ?? null
    }
    const outside = saveOutsideRoom(madeFrom, options.roomId)
    const base = outside === null ? madeFrom : { ...madeFrom, localRevision: null }
    const baseRevision = remoteBaseOf(madeFrom, copy)
    if (holdsOtherUnsentSave(copy, base)) await store.keepSave(options.canvasId, copy.revision)
    const syncStatus = await statusAfterSave(outbox, options.canvasId, copy, base)
    try {
      const metadata = await store.writeCanvas({
        id: options.canvasId,
        providerId: options.providerId,
        profileId: options.profileId,
        containerId: options.containerId,
        name: options.name,
        figBytes: options.figBytes,
        thumbBytes,
        coverBytes: options.coverBytes,
        statuses: options.statuses,
        syncStatus,
        editedFrom: baseRevision,
        // A document's first save writes only while there is still no copy.
        ifRevision: copy?.revision ?? null
      })
      return { copy, base, baseRevision, outside, metadata }
    } catch (error) {
      if (!(error instanceof LocalCopyChangedError)) throw error
    }
  }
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
  const outbox = runtime.outbox ?? getOutbox()
  const { copy, base, baseRevision, outside, metadata } = await writeOverCopy(
    options,
    runtime.store,
    outbox,
    thumbnailBytes
  )
  const queued = await runtime.enqueueCanvas({
    canvasId: options.canvasId,
    revision: metadata.revision,
    parentRevision: base.localRevision,
    ancestorRevisions: outside === null ? undefined : [outside],
    baseRevision,
    name: options.name
  })
  // Replacing the queued save it was made from, it builds on what that one did. The save is in
  // either way, and its job says so: a failure leaves only the copy's note of it behind.
  const builtOn = queued.baseRevision ?? null
  if (builtOn !== baseRevision) {
    await runtime.store
      .updateMeta(
        options.canvasId,
        { remoteRevision: builtOn },
        { expectedRevision: metadata.revision }
      )
      .catch((error: unknown) => console.warn('[Storage] recording a save’s base failed:', error))
  }
  // This save replaces the one it was made from in the queue, so what was set aside of it goes.
  // The save is in either way: a failure leaves it for the engine's next pump to drop, as a save
  // a queued one was made from.
  if (base.localRevision !== null && base.localRevision !== copy?.revision) {
    await runtime.store
      .dropKeptSaves(options.canvasId, base.localRevision)
      .catch((error: unknown) => console.warn('[Storage] dropping a replaced save failed:', error))
  }
  emitStorageWorkspaceEvent({
    ...storageLocationOf(options),
    documentId: options.canvasId,
    kind: 'changed'
  })
  return {
    revision: metadata.revision,
    base: {
      localRevision: metadata.revision,
      remoteRevision: builtOn,
      ...(options.roomId ? { roomId: options.roomId } : {})
    }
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
  /** Writes only over this revision of the copy, or with null while there is none; a copy saved over since stays. */
  ifRevision?: number | null
  /** Writes only while the copy has not uploaded this revision or a later one. */
  unlessSyncedSince?: number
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
      ifRevision: options.ifRevision,
      unlessSyncedSince: options.unlessSyncedSince
    })
    .catch((error: unknown) => {
      if (error instanceof LocalCopyChangedError) return null
      throw error
    })
  if (!written) return null
  const { revision } = written
  if (options.markSynced === false) return revision
  // Only the revision written here: a save another window made since has not uploaded.
  await getLocalCanvasStore().updateMeta(
    options.canvasId,
    {
      lastSyncedAt: options.updatedAt || new Date().toISOString(),
      syncStatus: 'synced',
      lastSyncError: null
    },
    { expectedRevision: revision }
  )
  await evictLocalFigCache(new Set([options.canvasId]))
  return revision
}
