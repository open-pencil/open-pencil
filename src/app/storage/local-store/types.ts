import type { StorageLayerStatus, StorageProviderID } from '@/app/integrations/storage/types'

/** Where a stored canvas lives besides its provider; see `StorageLocation`. */
type LocalCanvasLocation = {
  profileId?: string
  containerId?: string
}

/** `trashed`: the provider holds the document in its Trash, and saves wait for a restore. */
export type LocalSyncStatus = 'synced' | 'pending' | 'error' | 'conflict' | 'trashed'

/** Metadata for a stored canvas cached on device (document bytes stored separately). */
export type LocalCanvasMeta = LocalCanvasLocation & {
  id: string
  providerId: StorageProviderID
  name: string
  updatedAt: string
  /** Monotonic local revision; increments on each local write. */
  revision: number
  syncStatus: LocalSyncStatus
  lastSyncedAt: string | null
  lastSyncError: string | null
  /** Soft-deleted; hidden from UI until remote delete completes. */
  tombstoned: boolean
  hasFig: boolean
  hasThumb: boolean
  /** Size of the cached fig blob in bytes (set on write; backfilled by eviction). */
  figSize?: number
  /** Last time this canvas was opened on this device (LRU eviction key). */
  lastOpenedAt?: string
  /** The provider revision the local bytes were edited from, when the provider tracks them. */
  remoteRevision?: string | null
  /** The newer provider revision found when an upload conflicted, kept until resolved. */
  conflictRevision?: string | null
}

/** Index-only row for remote canvases not yet downloaded (no fig body). */
export type LocalCanvasIndexInput = Omit<
  LocalCanvasMeta,
  'hasFig' | 'hasThumb' | 'tombstoned' | 'revision'
> & {
  revision?: number
  hasFig?: boolean
  hasThumb?: boolean
}

export type LocalCanvasWriteInput = LocalCanvasLocation & {
  id: string
  providerId: StorageProviderID
  name: string
  updatedAt?: string
  /** The `.fig`; a Blob, as a save produces, is stored without being read into memory. */
  figBytes: Uint8Array | Blob
  thumbBytes?: Uint8Array | null
  /**
   * The cover the save drew for a provider that shows one, as Cloud's gallery does; a write
   * without one drops the cover an earlier write left, which no longer matches the file.
   */
  coverBytes?: Uint8Array | null
  /**
   * The layers with a status in the file, for a provider that reports them, as Cloud's webhooks
   * do; a write without them leaves the provider's last list as it was.
   */
  statuses?: StorageLayerStatus[]
  /** If set, keep this revision; otherwise increment from existing. */
  revision?: number
  syncStatus?: LocalSyncStatus
  /** Replaces the base revision, as when the bytes come straight from the provider. */
  remoteRevision?: string | null
}

/** The state a copy must still be in for a conditional removal to go ahead. */
export type LocalCanvasState = Pick<LocalCanvasMeta, 'revision' | 'syncStatus' | 'tombstoned'>

/** What a write kept for its revision besides the file, which syncing sends with that file. */
export type LocalCanvasRevisionExtras = {
  /** The cover the write drew; null for none. */
  cover: Uint8Array | null
  /** The layers with a status the write listed; undefined when it listed none. */
  statuses?: StorageLayerStatus[]
}
