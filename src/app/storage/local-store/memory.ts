import type { StorageLayerStatus } from '@/app/integrations/storage/types'
import {
  buildIndexMeta,
  buildWriteMeta,
  checkWriteOver,
  metaUpdateApplies,
  sameLocalCanvasState,
  sortAndFilterMetas
} from '@/app/storage/local-store/meta'
import type { KeptCanvasSave, LocalCanvasStore } from '@/app/storage/local-store/store'
import type { LocalCanvasMeta, LocalCanvasWriteInput } from '@/app/storage/local-store/types'

/** In-memory store for unit tests and environments without IndexedDB. */
export function createMemoryLocalCanvasStore(): LocalCanvasStore {
  const metas = new Map<string, LocalCanvasMeta>()
  const figs = new Map<string, Uint8Array>()
  const thumbs = new Map<string, Uint8Array>()
  const extras = new Map<
    string,
    { revision: number; cover: Uint8Array | null; statuses?: StorageLayerStatus[] }
  >()
  /** Kept saves by document, then by local revision. */
  const kept = new Map<string, Map<number, KeptCanvasSave>>()

  return {
    async listMetas(includeTombstones = false) {
      return sortAndFilterMetas([...metas.values()], includeTombstones)
    },

    async getMeta(id: string) {
      return metas.get(id) ?? null
    },

    async readFig(id: string) {
      const bytes = figs.get(id)
      return bytes ? new Uint8Array(bytes) : null
    },

    async readThumb(id: string) {
      const bytes = thumbs.get(id)
      return bytes ? new Uint8Array(bytes) : null
    },

    async readRevisionExtras(id: string, revision: number) {
      const kept = extras.get(id)
      if (kept?.revision !== revision) return { cover: null }
      return {
        cover: kept.cover && new Uint8Array(kept.cover),
        statuses: kept.statuses && structuredClone(kept.statuses)
      }
    },

    async writeCanvas(input: LocalCanvasWriteInput) {
      // Read before the copy is: a write that lands meanwhile is what this one checks against.
      const fig =
        input.figBytes instanceof Blob
          ? new Uint8Array(await input.figBytes.arrayBuffer())
          : new Uint8Array(input.figBytes)
      const existing = metas.get(input.id) ?? null
      checkWriteOver(input, existing)
      figs.set(input.id, fig)

      let hasThumb = existing?.hasThumb ?? false
      if (input.thumbBytes != null) {
        if (input.thumbBytes.byteLength > 0) {
          thumbs.set(input.id, new Uint8Array(input.thumbBytes))
          hasThumb = true
        } else {
          thumbs.delete(input.id)
          hasThumb = false
        }
      }

      const meta = buildWriteMeta(input, existing, hasThumb)
      metas.set(input.id, meta)
      if (input.coverBytes?.byteLength || input.statuses) {
        extras.set(input.id, {
          revision: meta.revision,
          cover: input.coverBytes?.byteLength ? new Uint8Array(input.coverBytes) : null,
          statuses: input.statuses && structuredClone(input.statuses)
        })
      } else {
        extras.delete(input.id)
      }
      // A save set aside before this write's cover and statuses went in takes them now, as the
      // IndexedDB store's does.
      const setAside = kept.get(input.id)?.get(meta.revision)
      if (setAside) {
        setAside.cover ??= input.coverBytes?.byteLength ? new Uint8Array(input.coverBytes) : null
        setAside.statuses ??= input.statuses && structuredClone(input.statuses)
      }
      return meta
    },

    async upsertIndexMeta(input) {
      const meta = buildIndexMeta(input, metas.get(input.id) ?? null)
      metas.set(input.id, meta)
      return meta
    },

    async writeThumb(id: string, thumbBytes: Uint8Array) {
      const existing = metas.get(id)
      if (!existing) return null
      thumbs.set(id, new Uint8Array(thumbBytes))
      // Thumb freshness is tracked by its own outbox job — never demote the
      // document's syncStatus here (it orphaned rows as 'pending' forever).
      const meta: LocalCanvasMeta = {
        ...existing,
        hasThumb: true
      }
      metas.set(id, meta)
      return meta
    },

    async updateMeta(id: string, patch: Partial<LocalCanvasMeta>, options) {
      const existing = metas.get(id)
      if (!existing || !metaUpdateApplies(existing, options)) {
        return null
      }
      const next = { ...existing, ...patch, id: existing.id }
      metas.set(id, next)
      return next
    },

    async tombstone(id: string) {
      const existing = metas.get(id)
      if (!existing) return null
      const next: LocalCanvasMeta = {
        ...existing,
        tombstoned: true,
        syncStatus: 'pending',
        updatedAt: new Date().toISOString()
      }
      metas.set(id, next)
      return next
    },

    async clearFig(id: string) {
      const existing = metas.get(id)
      if (!existing) return null
      figs.delete(id)
      const meta: LocalCanvasMeta = { ...existing, hasFig: false, figSize: 0 }
      metas.set(id, meta)
      return meta
    },

    async keepSave(id: string, revision: number) {
      const meta = metas.get(id)
      const fig = figs.get(id)
      if (meta?.revision !== revision || !meta.hasFig || !fig) return false
      const saved = extras.get(id)
      const own = saved?.revision === revision ? saved : undefined
      const saves = kept.get(id) ?? new Map<number, KeptCanvasSave>()
      saves.set(revision, {
        fig: new Uint8Array(fig),
        cover: own?.cover ? new Uint8Array(own.cover) : null,
        statuses: own?.statuses && structuredClone(own.statuses)
      })
      kept.set(id, saves)
      return true
    },

    async readKeptSave(id: string, revision: number) {
      const save = kept.get(id)?.get(revision)
      if (!save) return null
      return {
        fig: new Uint8Array(save.fig),
        cover: save.cover ? new Uint8Array(save.cover) : null,
        statuses: save.statuses && structuredClone(save.statuses)
      }
    },

    async dropKeptSaves(id: string, revision?: number) {
      if (revision === undefined) kept.delete(id)
      else kept.get(id)?.delete(revision)
      if (kept.get(id)?.size === 0) kept.delete(id)
    },

    async listKeptSaves() {
      return [...kept].flatMap(([id, saves]) =>
        [...saves.keys()].map((revision) => ({ id, revision }))
      )
    },

    async remove(id: string, options) {
      const expected = options?.unchangedFrom
      const existing = metas.get(id)
      if (expected && (!existing || !sameLocalCanvasState(existing, expected))) return false
      kept.delete(id)
      metas.delete(id)
      figs.delete(id)
      thumbs.delete(id)
      extras.delete(id)
      return true
    },

    async clearAll() {
      metas.clear()
      figs.clear()
      thumbs.clear()
      extras.clear()
      kept.clear()
    }
  }
}
