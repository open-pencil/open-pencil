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
  /**
   * A document's thumbnail under its ID, and beside it, under `revisionKey`, what the write of its
   * current revision kept besides the file. They share the file's transaction, so a save set aside
   * always has its cover and statuses, and the store keeps the version the stable release opens,
   * which reads only the thumbnails.
   */
  thumb: {
    key: string
    value: StoredBinary | RevisionExtrasRow
  }
}

/** What a write kept for its revision besides the file: the cover it drew, and its statuses. */
type RevisionExtrasRow = { cover: StoredBinary | null; statuses?: StorageLayerStatus[] }

/** Where the `thumb` store keeps what the write of local `revision` kept besides the file. */
function revisionKey(id: string, revision: number): string {
  return `${id}\u0000${revision}`
}

/** Every revision's extras of document `id` in the `thumb` store, and not its thumbnail. */
function revisionsOf(id: string): IDBKeyRange {
  return IDBKeyRange.bound(`${id}\u0000`, `${id}\u0001`, false, true)
}

function isRevisionExtras(value: StoredBinary | RevisionExtrasRow): value is RevisionExtrasRow {
  return !(value instanceof Blob || value instanceof Uint8Array || value instanceof ArrayBuffer)
}

/**
 * The covers the 0.19 release kept, in a database of its own, by document, with the revision each
 * was drawn for. Read for a save that release left queued, and cleared with the document.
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

interface LocalCanvasCoverDatabase extends DBSchema {
  cover: {
    key: string
    value: { revision: number; bytes: StoredBinary }
  }
}

/**
 * Saves set aside while another window's save holds the copy, by document and local revision, in
 * a database of their own so the canvas database keeps the version the stable release opens. Each
 * goes once its upload settles.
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
    const stored = await (await database.open()).get(storeName, id)
    return stored && !isRevisionExtras(stored) ? readStoredBinary(stored) : null
  }

  /** The cover the 0.19 release kept for `revision`, for a save it left queued. */
  async function earlierCover(id: string, revision: number): Promise<StoredBinary | null> {
    const kept = await (await covers.open()).get('cover', id)
    return kept?.revision === revision ? kept.bytes : null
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
      const extras = await (await database.open()).get('thumb', revisionKey(id, revision))
      if (extras && isRevisionExtras(extras)) {
        return {
          cover: await readStoredBinary(extras.cover ?? undefined),
          statuses: extras.statuses
        }
      }
      return { cover: await readStoredBinary((await earlierCover(id, revision)) ?? undefined) }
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
      // The cover and statuses of this revision, or none: an earlier revision's no longer match
      // the file, and a save of it still queued was set aside with them before this write.
      await thumbStore.delete(revisionsOf(input.id))
      if (input.coverBytes?.byteLength || input.statuses) {
        const extras: RevisionExtrasRow = {
          cover: input.coverBytes?.byteLength ? storeBinary(input.coverBytes) : null
        }
        if (input.statuses) extras.statuses = input.statuses
        await thumbStore.put(extras, revisionKey(input.id, meta.revision))
      }
      await transaction.done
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
      // The row, file, cover, and statuses read together, so what is kept is the revision's.
      const transaction = (await database.open()).transaction(['meta', 'fig', 'thumb'], 'readonly')
      const meta = await transaction.objectStore('meta').get(id)
      const fig = await transaction.objectStore('fig').get(id)
      const stored = await transaction.objectStore('thumb').get(revisionKey(id, revision))
      await transaction.done
      if (meta?.revision !== revision || !meta.hasFig || !fig) return false
      const extras = stored && isRevisionExtras(stored) ? stored : undefined
      const cover = extras ? extras.cover : await earlierCover(id, revision)
      await (
        await kept.open()
      ).put('save', { fig, cover, statuses: extras?.statuses }, [id, revision])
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
        transaction.objectStore('thumb').delete(id),
        transaction.objectStore('thumb').delete(revisionsOf(id))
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
