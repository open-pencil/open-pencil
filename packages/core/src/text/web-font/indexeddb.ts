import { openDB, type IDBPDatabase } from 'idb'

import type { WebFontStore } from '#core/text/font/sources'

/** A browser's store of downloaded fonts, which can say what it holds and empty itself. */
export interface IndexedDBFontStore extends WebFontStore {
  /** The font files kept and their total size; provider answers are not counted. */
  usage(): Promise<{ files: number; bytes: number }>
  /** Removes every font file and provider answer kept. */
  clear(): Promise<void>
  /** Closes the connection; the next call opens it again. */
  close(): Promise<void>
}

const ITEMS = 'items'
const FILES = 'fonts:files:'

/**
 * A {@link WebFontStore} in the page's IndexedDB, in a database of its own, `name`. For a browser
 * host to pass to `fontManager.setWebFontStore`; throws where IndexedDB is missing.
 */
export function createIndexedDBFontStore(name = 'open-pencil-fonts'): IndexedDBFontStore {
  if (typeof indexedDB === 'undefined') throw new Error('IndexedDB is unavailable here')
  let database: Promise<IDBPDatabase> | null = null
  const open = () => {
    // A failed open is not kept, so the next call tries again once IndexedDB recovers.
    database ??= openDB(name, 1, {
      upgrade: (db) => {
        db.createObjectStore(ITEMS)
      }
    }).catch((error: unknown) => {
      database = null
      throw error
    })
    return database
  }
  const get = async (key: string): Promise<unknown> =>
    ((await (await open()).get(ITEMS, key)) as unknown) ?? null
  const set = async (key: string, value: unknown): Promise<void> => {
    await (await open()).put(ITEMS, value, key)
  }

  return {
    getItem: get,
    setItem: set,
    getItemRaw: get,
    setItemRaw: set,
    async usage() {
      const files = IDBKeyRange.bound(FILES, `${FILES}￿`)
      let count = 0
      let bytes = 0
      let cursor = await (await open()).transaction(ITEMS).store.openCursor(files)
      while (cursor) {
        count++
        bytes += ArrayBuffer.isView(cursor.value) ? cursor.value.byteLength : 0
        cursor = await cursor.continue()
      }
      return { files: count, bytes }
    },
    async clear() {
      await (await open()).clear(ITEMS)
    },
    async close() {
      const opened = database
      database = null
      ;(await opened?.catch(() => null))?.close()
    }
  }
}
