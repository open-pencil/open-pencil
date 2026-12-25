import type { DBSchema } from 'idb'

import type { StorageLayerStatus } from '@/app/integrations/storage/types'
import {
  APP_DATABASE_NAMES,
  binaryStorage,
  connectAppDatabase,
  defineAppDatabase,
  type AppDatabase,
  readStoredBinary,
  storedBinary,
  type StoredBinary
} from '@/app/storage/idb'
import {
  buildIndexMeta,
  buildWriteMeta,
  checkWriteOver,
  metaUpdateApplies,
  sameLocalCanvasState,
  sortAndFilterMetas
} from '@/app/storage/local-store/meta'
import type { LocalCanvasStore } from '@/app/storage/local-store/store'
import type { LocalCanvasMeta, LocalCanvasWriteInput } from '@/app/storage/local-store/types'

const localCanvasDatabase = defineAppDatabase<LocalCanvasDatabase>({
  name: APP_DATABASE_NAMES.localCanvas,
  version: 1,
  callbacks: {
    upgrade(database) {
      if (!database.objectStoreNames.contains('meta')) {
        database.createObjectStore('meta', { keyPath: 'id' })
      }
      if (!database.objectStoreNames.contains('fig')) database.createObjectStore('fig')
      if (!database.objectStoreNames.contains('thumb')) database.createObjectStore('thumb')
    }
  }
})

interface LocalCanvasDatabase extends DBSchema {
  meta: {
    key: string
    value: LocalCanvasMeta
  }
  fig: {
    key: string
    value: StoredBinary
  }
  thumb: {
    key: string
    value: StoredBinary
  }
}

/**
 * What a save kept for its revision besides the file: the cover it drew and the layers with a
 * status it listed. They are in a database of their own so the canvas database keeps the version
 * the stable release opens, and each names the local revision it was kept for. A row may lack
 * either; the releases that kept only covers read one without bytes as no cover.
 */
const localCanvasCoverDatabase = defineAppDatabase<LocalCanvasCoverDatabase>({
  name: APP_DATABASE_NAMES.localCanvasCovers,
  version: 1,
  callbacks: {
    upgrade(database) {
      if (!database.objectStoreNames.contains('cover')) database.createObjectStore('cover')
    }
  }
})

/** What one save kept for its revision; the releases that kept only covers always set `bytes`. */
type RevisionExtrasRow = { revision: number; bytes?: StoredBinary; statuses?: StorageLayerStatus[] }

interface LocalCanvasCoverDatabase extends DBSchema {
  cover: {
    key: string
    value: RevisionExtrasRow
  }
}

/**
 * Saves set aside while another window's save holds the copy, by document and local revision, in
 * a database of their own for the same reason as covers. Each goes once its upload settles.
 */
const localCanvasKeptDatabase = defineAppDatabase<LocalCanvasKeptDatabase>({
  name: APP_DATABASE_NAMES.localCanvasKept,
  version: 1,
  callbacks: {
    upgrade(database) {
      if (!database.objectStoreNames.contains('save')) database.createObjectStore('save')
    }
  }
})

interface LocalCanvasKeptDatabase extends DBSchema {
  save: {
    key: [string, number]
    value: { fig: StoredBinary; cover: StoredBinary | null; statuses?: StorageLayerStatus[] }
  }
}

/** Every kept save of document `id`. */
function keptSavesOf(id: string): IDBKeyRange {
  return IDBKeyRange.bound([id, -Infinity], [id, Infinity])
}

function connectDatabase(): AppDatabase<LocalCanvasDatabase> {
  return connectAppDatabase(localCanvasDatabase)
}

/** IndexedDB-backed local canvas store (meta + fig/thumb blobs). */
export function createIdbLocalCanvasStore(): LocalCanvasStore {
  const database = connectDatabase()
  const covers = connectAppDatabase(localCanvasCoverDatabase)
  const kept = connectAppDatabase(localCanvasKeptDatabase)

  async function readBinary(storeName: 'fig' | 'thumb', id: string): Promise<Uint8Array | null> {
    return readStoredBinary(await (await database.open()).get(storeName, id))
  }

  /**
   * Gives kept save `revision` the cover and statuses its write left, once they are in. A write
   * puts them in after its file, in another database, so another window may set the revision aside
   * between the two: the write and the set-aside each call this after their own step, and
   * whichever goes second fills the kept save, in either order.
   */
  async function fillKeptSave(id: string, revision: number): Promise<void> {
    const extras = await (await covers.open()).get('cover', id)
    if (extras?.revision !== revision || (!extras.bytes && !extras.statuses)) return
    const transaction = (await kept.open()).transaction('save', 'readwrite')
    const saves = transaction.objectStore('save')
    const save = await saves.get([id, revision])
    if (save && ((!save.cover && extras.bytes) || (!save.statuses && extras.statuses))) {
      await saves.put(
        {
          ...save,
          cover: save.cover ?? extras.bytes ?? null,
          statuses: save.statuses ?? extras.statuses
        },
        [id, revision]
      )
    }
    await transaction.done
  }

  return {
    async listMetas(includeTombstones = false) {
      return sortAndFilterMetas(await (await database.open()).getAll('meta'), includeTombstones)
    },

    async getMeta(id: string) {
      return (await (await database.open()).get('meta', id)) ?? null
    },

    async readFig(id: string) {
      return readBinary('fig', id)
    },

    async readThumb(id: string) {
      return readBinary('thumb', id)
    },

    async readRevisionExtras(id: string, revision: number) {
      const kept = await (await covers.open()).get('cover', id)
      if (kept?.revision !== revision) return { cover: null }
      return { cover: await readStoredBinary(kept.bytes), statuses: kept.statuses }
    },

    async writeCanvas(input: LocalCanvasWriteInput) {
      const storeBinary = await binaryStorage()
      const fig = await storedBinary(input.figBytes)
      const transaction = (await database.open()).transaction(['meta', 'fig', 'thumb'], 'readwrite')
      const figStore = transaction.objectStore('fig')
      const thumbStore = transaction.objectStore('thumb')
      const metaStore = transaction.objectStore('meta')
      const existing = (await metaStore.get(input.id)) ?? null
      checkWriteOver(input, existing)

      let hasThumb = existing?.hasThumb ?? false
      await figStore.put(fig, input.id)

      if (input.thumbBytes != null) {
        if (input.thumbBytes.byteLength > 0) {
          await thumbStore.put(storeBinary(input.thumbBytes), input.id)
          hasThumb = true
        } else {
          await thumbStore.delete(input.id)
          hasThumb = false
        }
      }

      const meta = buildWriteMeta(input, existing, hasThumb)
      await metaStore.put(meta)
      await transaction.done
      // The cover and statuses of this revision, or none: an earlier revision's no longer match
      // the file. A save that lost the race to a newer one leaves the newer revision's in place.
      const coverTransaction = (await covers.open()).transaction('cover', 'readwrite')
      const coverStore = coverTransaction.objectStore('cover')
      const stored = await coverStore.get(input.id)
      if (!stored || stored.revision <= meta.revision) {
        if (input.coverBytes?.byteLength || input.statuses) {
          const kept: RevisionExtrasRow = { revision: meta.revision }
          if (input.coverBytes?.byteLength) kept.bytes = storeBinary(input.coverBytes)
          if (input.statuses) kept.statuses = input.statuses
          await coverStore.put(kept, input.id)
        } else {
          await coverStore.delete(input.id)
        }
      }
      await coverTransaction.done
      await fillKeptSave(input.id, meta.revision)
      return meta
    },

    async upsertIndexMeta(input) {
      const transaction = (await database.open()).transaction('meta', 'readwrite')
      const store = transaction.objectStore('meta')
      const existing = (await store.get(input.id)) ?? null
      const meta = buildIndexMeta(input, existing)
      await store.put(meta)
      await transaction.done
      return meta
    },

    async writeThumb(id: string, thumbBytes: Uint8Array) {
      const storeBinary = await binaryStorage()
      const transaction = (await database.open()).transaction(['meta', 'thumb'], 'readwrite')
      const metaStore = transaction.objectStore('meta')
      const existing = await metaStore.get(id)
      if (!existing) {
        await transaction.done
        return null
      }
      await transaction.objectStore('thumb').put(storeBinary(thumbBytes), id)
      // Thumb freshness is tracked by its own outbox job — never demote the
      // document's syncStatus here (it orphaned rows as 'pending' forever).
      const meta: LocalCanvasMeta = { ...existing, hasThumb: true }
      await metaStore.put(meta)
      await transaction.done
      return meta
    },

    async updateMeta(id: string, patch: Partial<LocalCanvasMeta>, options) {
      const transaction = (await database.open()).transaction('meta', 'readwrite')
      const store = transaction.objectStore('meta')
      const existing = await store.get(id)
      if (!existing || !metaUpdateApplies(existing, options)) {
        await transaction.done
        return null
      }
      const next = { ...existing, ...patch, id: existing.id }
      await store.put(next)
      await transaction.done
      return next
    },

    async tombstone(id: string) {
      return this.updateMeta(id, {
        tombstoned: true,
        syncStatus: 'pending',
        updatedAt: new Date().toISOString()
      })
    },

    async clearFig(id: string) {
      const transaction = (await database.open()).transaction(['meta', 'fig'], 'readwrite')
      const metaStore = transaction.objectStore('meta')
      const existing = await metaStore.get(id)
      if (!existing) {
        await transaction.done
        return null
      }
      await transaction.objectStore('fig').delete(id)
      const meta: LocalCanvasMeta = { ...existing, hasFig: false, figSize: 0 }
      await metaStore.put(meta)
      await transaction.done
      return meta
    },

    async keepSave(id: string, revision: number) {
      // The row and file read together, so the bytes kept are the revision's.
      const transaction = (await database.open()).transaction(['meta', 'fig'], 'readonly')
      const meta = await transaction.objectStore('meta').get(id)
      const fig = await transaction.objectStore('fig').get(id)
      await transaction.done
      if (meta?.revision !== revision || !meta.hasFig || !fig) return false
      const saved = await (await covers.open()).get('cover', id)
      const own = saved?.revision === revision ? saved : undefined
      await (
        await kept.open()
      ).put('save', { fig, cover: own?.bytes ?? null, statuses: own?.statuses }, [id, revision])
      await fillKeptSave(id, revision)
      return true
    },

    async readKeptSave(id: string, revision: number) {
      const save = await (await kept.open()).get('save', [id, revision])
      const fig = await readStoredBinary(save?.fig)
      if (!save || !fig) return null
      return {
        fig,
        cover: await readStoredBinary(save.cover ?? undefined),
        statuses: save.statuses
      }
    },

    async dropKeptSaves(id: string, revision?: number) {
      await (
        await kept.open()
      ).delete('save', revision === undefined ? keptSavesOf(id) : [id, revision])
    },

    async listKeptSaves() {
      const keys = await (await kept.open()).getAllKeys('save')
      return keys.map(([id, revision]) => ({ id, revision }))
    },

    async remove(id: string, options) {
      const transaction = (await database.open()).transaction(['meta', 'fig', 'thumb'], 'readwrite')
      const expected = options?.unchangedFrom
      if (expected) {
        const existing = await transaction.objectStore('meta').get(id)
        if (!existing || !sameLocalCanvasState(existing, expected)) {
          await transaction.done
          return false
        }
      }
      await Promise.all([
        transaction.objectStore('meta').delete(id),
        transaction.objectStore('fig').delete(id),
        transaction.objectStore('thumb').delete(id)
      ])
      await transaction.done
      await (await covers.open()).delete('cover', id)
      await (await kept.open()).delete('save', keptSavesOf(id))
      return true
    },

    async clearAll() {
      const transaction = (await database.open()).transaction(['meta', 'fig', 'thumb'], 'readwrite')
      await Promise.all([
        transaction.objectStore('meta').clear(),
        transaction.objectStore('fig').clear(),
        transaction.objectStore('thumb').clear()
      ])
      await transaction.done
      await (await covers.open()).clear('cover')
      await (await kept.open()).clear('save')
    }
  }
}
