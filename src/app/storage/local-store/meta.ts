import { compareCodeUnits } from '@open-pencil/std/strings'

import type { UpdateLocalCanvasMetaOptions } from '@/app/storage/local-store/store'
import type {
  LocalCanvasIndexInput,
  LocalCanvasMeta,
  LocalCanvasState,
  LocalCanvasWriteInput
} from '@/app/storage/local-store/types'

/** Whether a meta update made with `options` applies to the row as it is. */
export function metaUpdateApplies(
  existing: LocalCanvasMeta,
  options: UpdateLocalCanvasMetaOptions = {}
): boolean {
  if (options.expectedRevision != null && existing.revision !== options.expectedRevision) {
    return false
  }
  const since = options.unlessSyncedSince
  return since == null || existing.syncedRevision == null || existing.syncedRevision < since
}

/** Newest-first, tombstones hidden unless asked for. */
export function sortAndFilterMetas(
  all: LocalCanvasMeta[],
  includeTombstones: boolean
): LocalCanvasMeta[] {
  const filtered = includeTombstones ? all : all.filter((m) => !m.tombstoned)
  return filtered.sort((a, b) => compareCodeUnits(b.updatedAt, a.updatedAt))
}

/**
 * Local edits keep the revision they build on, or take the one the save names, and any
 * unresolved conflict; bytes written straight from the provider replace the base revision, are
 * that revision, and leave nothing to resolve.
 */
function writtenRevisions(
  input: LocalCanvasWriteInput,
  existing: LocalCanvasMeta | null,
  revision: number
): Pick<LocalCanvasMeta, 'remoteRevision' | 'syncedRevision' | 'syncedRemoteRevision'> {
  if (input.remoteRevision !== undefined) {
    return {
      remoteRevision: input.remoteRevision,
      syncedRevision: revision,
      syncedRemoteRevision: input.remoteRevision
    }
  }
  return {
    remoteRevision:
      input.editedFrom !== undefined ? input.editedFrom : (existing?.remoteRevision ?? null),
    syncedRevision: existing?.syncedRevision ?? null,
    syncedRemoteRevision: existing?.syncedRemoteRevision ?? null
  }
}

type CanvasIdentity = Pick<
  LocalCanvasMeta,
  'id' | 'providerId' | 'profileId' | 'containerId' | 'name'
>

/** A write may omit where the canvas lives; it stays where it was. */
function canvasIdentity(input: CanvasIdentity, existing: LocalCanvasMeta | null): CanvasIdentity {
  return {
    id: input.id,
    providerId: input.providerId,
    profileId: input.profileId ?? existing?.profileId,
    containerId: input.containerId ?? existing?.containerId,
    name: input.name
  }
}

/** A conditional write found the copy moved on from the revision it was for, and left it. */
export class LocalCopyChangedError extends Error {
  constructor(id: string) {
    super(`The local copy of ${id} changed`)
    this.name = 'LocalCopyChangedError'
  }
}

/**
 * Refuses a conditional write over a copy that moved on from its `ifRevision`, or is gone; with a
 * null one, over a copy written since there was none.
 */
export function checkWriteOver(input: LocalCanvasWriteInput, existing: LocalCanvasMeta | null) {
  if (input.ifRevision !== undefined && (existing?.revision ?? null) !== input.ifRevision) {
    throw new LocalCopyChangedError(input.id)
  }
  const since = input.unlessSyncedSince
  if (since != null && existing?.syncedRevision != null && existing.syncedRevision >= since) {
    throw new LocalCopyChangedError(input.id)
  }
}

/** Meta row for a full canvas write (fig bytes present). */
export function buildWriteMeta(
  input: LocalCanvasWriteInput,
  existing: LocalCanvasMeta | null,
  hasThumb: boolean
): LocalCanvasMeta {
  const revision = input.revision ?? (existing ? existing.revision + 1 : 1)
  return {
    ...canvasIdentity(input, existing),
    updatedAt: input.updatedAt ?? new Date().toISOString(),
    revision,
    syncStatus: input.syncStatus ?? 'pending',
    lastSyncedAt: existing?.lastSyncedAt ?? null,
    lastSyncError: input.syncStatus === 'synced' ? null : (existing?.lastSyncError ?? null),
    // A deleted canvas stays deleted — an in-flight autosave must not resurrect it
    tombstoned: existing?.tombstoned ?? false,
    hasFig: true,
    hasThumb,
    figSize: input.figBytes instanceof Blob ? input.figBytes.size : input.figBytes.byteLength,
    lastOpenedAt: existing?.lastOpenedAt,
    ...writtenRevisions(input, existing, revision)
  }
}

/** Meta row for an index-only upsert (remote canvas, no local fig). */
export function buildIndexMeta(
  input: LocalCanvasIndexInput,
  existing: LocalCanvasMeta | null
): LocalCanvasMeta {
  const remoteRevision = input.remoteRevision ?? existing?.remoteRevision ?? null
  return {
    ...canvasIdentity(input, existing),
    updatedAt: input.updatedAt,
    revision: input.revision ?? existing?.revision ?? 1,
    syncStatus: input.syncStatus,
    lastSyncedAt: input.lastSyncedAt,
    lastSyncError: input.lastSyncError,
    tombstoned: false,
    hasFig: input.hasFig ?? existing?.hasFig ?? false,
    hasThumb: input.hasThumb ?? existing?.hasThumb ?? false,
    remoteRevision,
    syncedRevision: existing?.syncedRevision ?? null,
    syncedRemoteRevision: existing?.syncedRemoteRevision ?? null,
    droppedRevision: existing?.droppedRevision ?? null
  }
}

/** Whether a row is still in the state a caller read it in. */
export function sameLocalCanvasState(row: LocalCanvasMeta, state: LocalCanvasState): boolean {
  return (
    row.revision === state.revision &&
    row.syncStatus === state.syncStatus &&
    row.tombstoned === state.tombstoned
  )
}
