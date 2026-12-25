import { createIdbLocalCanvasStore } from '@/app/storage/local-store/idb'
import { createMemoryLocalCanvasStore } from '@/app/storage/local-store/memory'
import type {
  LocalCanvasIndexInput,
  LocalCanvasMeta,
  LocalCanvasRevisionExtras,
  LocalCanvasState,
  LocalCanvasWriteInput
} from '@/app/storage/local-store/types'

export type UpdateLocalCanvasMetaOptions = {
  /** Apply only if the row still has this revision. */
  expectedRevision?: number
  /**
   * Apply only while the copy has not uploaded this revision or a later one: its synced revision,
   * if any, is older. Revisions upload in order, so a later one synced means this one is settled.
   */
  unlessSyncedSince?: number
}

export type RemoveLocalCanvasOptions = {
  /** Remove only if the row is still in this state, checked in the same transaction. */
  unchangedFrom?: LocalCanvasState
}

/** A save set aside with the cover it drew and the statuses it listed, until its upload settles. */
export type KeptCanvasSave = LocalCanvasRevisionExtras & { fig: Uint8Array }

/** Which kept save: a document and the local revision the save wrote. */
export type KeptCanvasSaveKey = { id: string; revision: number }

export type LocalCanvasStore = {
  listMetas(includeTombstones?: boolean): Promise<LocalCanvasMeta[]>
  getMeta(id: string): Promise<LocalCanvasMeta | null>
  readFig(id: string): Promise<Uint8Array | null>
  readThumb(id: string): Promise<Uint8Array | null>
  /** What the write of local `revision` kept besides the file, which syncing sends with it. */
  readRevisionExtras(id: string, revision: number): Promise<LocalCanvasRevisionExtras>
  writeCanvas(input: LocalCanvasWriteInput): Promise<LocalCanvasMeta>
  /** Index-only row for remote canvases not yet downloaded (no fig body). */
  upsertIndexMeta(meta: LocalCanvasIndexInput): Promise<LocalCanvasMeta>
  writeThumb(id: string, thumbBytes: Uint8Array): Promise<LocalCanvasMeta | null>
  updateMeta(
    id: string,
    patch: Partial<LocalCanvasMeta>,
    options?: UpdateLocalCanvasMetaOptions
  ): Promise<LocalCanvasMeta | null>
  tombstone(id: string): Promise<LocalCanvasMeta | null>
  /** Drop only the cached fig blob (eviction) — meta and thumb stay. */
  clearFig(id: string): Promise<LocalCanvasMeta | null>
  /**
   * Sets the copy's bytes and cover aside while the copy still holds local `revision`, so a save
   * made from other content can take the copy while that one waits to upload. Says whether it did.
   */
  keepSave(id: string, revision: number): Promise<boolean>
  readKeptSave(id: string, revision: number): Promise<KeptCanvasSave | null>
  /** Drops the kept save of `revision`, or every kept save of the document. */
  dropKeptSaves(id: string, revision?: number): Promise<void>
  listKeptSaves(): Promise<KeptCanvasSaveKey[]>
  /** Removes the copy and its kept saves, and says whether it did; a changed row stays under `unchangedFrom`. */
  remove(id: string, options?: RemoveLocalCanvasOptions): Promise<boolean>
  clearAll(): Promise<void>
}

let singleton: LocalCanvasStore | null = null
let usingMemoryFallback = false

export function isLocalCanvasStoreMemoryFallback(): boolean {
  return usingMemoryFallback
}

/** Reset singleton (tests). */
export function resetLocalCanvasStoreForTests(store?: LocalCanvasStore) {
  singleton = store ?? null
  usingMemoryFallback = false
}

/**
 * Process-wide local canvas store.
 * Prefers IndexedDB; falls back to memory (logged) if IDB is unavailable.
 */
export function getLocalCanvasStore(): LocalCanvasStore {
  if (singleton) return singleton
  try {
    if (typeof indexedDB !== 'undefined') {
      singleton = createIdbLocalCanvasStore()
      usingMemoryFallback = false
      return singleton
    }
  } catch (error) {
    console.warn('[Storage] IndexedDB local store unavailable, using memory:', error)
  }
  singleton = createMemoryLocalCanvasStore()
  usingMemoryFallback = true
  return singleton
}
