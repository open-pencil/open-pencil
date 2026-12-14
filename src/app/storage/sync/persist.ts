import { extractFigThumbnailFromReader } from '@open-pencil/fig'

import { storageLocationOf } from '@/app/integrations/storage/location'
import type { StorageLocation } from '@/app/integrations/storage/types'
import { evictLocalFigCache } from '@/app/storage/cache-eviction'
import { getLocalCanvasStore } from '@/app/storage/local-store'
import type { LocalCanvasStore } from '@/app/storage/local-store/store'
import { remoteBaseOf } from '@/app/storage/sync/base'
import { enqueuePutCanvas, type PutCanvasInput } from '@/app/storage/sync/engine'
import type { StorageSaveBase } from '@/app/storage/sync/types'
import { emitStorageWorkspaceEvent } from '@/app/storage/workspace/events'

export type StoragePersistenceDependencies = {
  store: LocalCanvasStore
  enqueueCanvas(job: PutCanvasInput): Promise<void>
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
  const metadata = await runtime.store.writeCanvas({
    id: options.canvasId,
    providerId: options.providerId,
    profileId: options.profileId,
    containerId: options.containerId,
    name: options.name,
    figBytes: options.figBytes,
    thumbBytes: thumbnailBytes,
    coverBytes: options.coverBytes,
    syncStatus: 'pending'
  })
  await runtime.enqueueCanvas({
    canvasId: options.canvasId,
    revision: metadata.revision,
    parentRevision: base.localRevision,
    baseRevision
  })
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
    base: { localRevision: metadata.revision, remoteRevision: baseRevision }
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
}

/** Writes provider bytes as this device's copy; returns the copy's revision that holds them. */
export async function seedStorageCanvasFromRemote(
  options: SeedStorageCanvasOptions
): Promise<number> {
  const { revision } = await getLocalCanvasStore().writeCanvas({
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
    syncStatus: options.markSynced === false ? 'pending' : 'synced'
  })
  if (options.markSynced === false) return revision
  await getLocalCanvasStore().updateMeta(options.canvasId, {
    lastSyncedAt: options.updatedAt || new Date().toISOString(),
    syncStatus: 'synced',
    lastSyncError: null
  })
  await evictLocalFigCache(new Set([options.canvasId]))
  return revision
}
