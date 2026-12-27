import type { DBSchema } from 'idb'

import { compareCodeUnits } from '@open-pencil/std/strings'

import { recoveryRecord } from '@/app/document/recovery/record'
import type {
  RecoverySnapshot,
  RecoverySnapshotInput,
  RecoverySnapshotMeta,
  RecoveryStore
} from '@/app/document/recovery/types'
import {
  APP_DATABASE_NAMES,
  binaryBlob,
  binaryStorage,
  defineAppDatabase,
  connectAppDatabase,
  readStoredBinary,
  storedBinary,
  type StoredBinary
} from '@/app/storage/idb'

const recoveryDatabase = defineAppDatabase<RecoveryDatabase>({
  name: APP_DATABASE_NAMES.recovery,
  version: 2,
  callbacks: {
    upgrade(database) {
      if (!database.objectStoreNames.contains('meta'))
        database.createObjectStore('meta', { keyPath: 'id' })
      if (!database.objectStoreNames.contains('fig')) database.createObjectStore('fig')
      if (!database.objectStoreNames.contains('cover')) database.createObjectStore('cover')
    }
  }
})

/** Chromium reads 2 GiB less 2 MiB of a file in one call, and not 1 MiB more. */
const WHOLE_READ_LIMIT = 2 * 1024 ** 3 - 2 * 1024 ** 2

/**
 * v0.19 reads a copy whole, and hides older ones until a restart if that fails. A copy too large
 * for it is kept in a list, which it takes for a damaged file.
 */
type StoredCopy = StoredBinary | [Blob]

function storedCopy(fig: StoredBinary): StoredCopy {
  return fig instanceof Blob && fig.size > WHOLE_READ_LIMIT ? [fig] : fig
}

function copyBlob(stored: StoredCopy): Blob {
  return Array.isArray(stored) ? stored[0] : binaryBlob(stored)
}

interface RecoveryDatabase extends DBSchema {
  meta: {
    key: string
    value: RecoverySnapshotMeta
  }
  fig: {
    key: string
    value: StoredCopy
  }
  cover: {
    key: string
    value: StoredBinary
  }
}

export function createIdbRecoveryStore(): RecoveryStore {
  const database = connectAppDatabase(recoveryDatabase)

  return {
    async list() {
      const rows = await (await database.open()).getAll('meta')
      return rows.toSorted((left, right) => compareCodeUnits(right.updatedAt, left.updatedAt))
    },

    async read(id: string) {
      const db = await database.open()
      const transaction = db.transaction(['meta', 'fig'])
      const [metadata, stored] = await Promise.all([
        transaction.objectStore('meta').get(id),
        transaction.objectStore('fig').get(id)
      ])
      await transaction.done
      return metadata && stored
        ? ({ ...metadata, figBytes: copyBlob(stored) } satisfies RecoverySnapshot)
        : null
    },

    async readCover(id: string) {
      return readStoredBinary(await (await database.open()).get('cover', id))
    },

    async write(input: RecoverySnapshotInput) {
      const db = await database.open()
      const storeBinary = await binaryStorage()
      const fig = storedCopy(await storedBinary(input.figBytes))
      const transaction = db.transaction(['meta', 'fig', 'cover'], 'readwrite')
      const metadata = recoveryRecord(input)
      await Promise.all([
        transaction.objectStore('meta').put(metadata),
        transaction.objectStore('fig').put(fig, input.id),
        input.cover
          ? transaction.objectStore('cover').put(storeBinary(input.cover), input.id)
          : transaction.objectStore('cover').delete(input.id),
        transaction.done
      ])
      return metadata
    },

    async remove(id: string) {
      const db = await database.open()
      const transaction = db.transaction(['meta', 'fig', 'cover'], 'readwrite')
      await Promise.all([
        transaction.objectStore('meta').delete(id),
        transaction.objectStore('fig').delete(id),
        transaction.objectStore('cover').delete(id),
        transaction.done
      ])
    },

    async claim(id: string, sessionId: string, from: string) {
      const db = await database.open()
      const transaction = db.transaction('meta', 'readwrite')
      const metadata = await transaction.store.get(id)
      if (!metadata || metadata.sessionId !== from) return false
      await transaction.store.put({ ...metadata, sessionId })
      await transaction.done
      return true
    },

    async clear() {
      const db = await database.open()
      const transaction = db.transaction(['meta', 'fig', 'cover'], 'readwrite')
      await Promise.all([
        transaction.objectStore('meta').clear(),
        transaction.objectStore('fig').clear(),
        transaction.objectStore('cover').clear(),
        transaction.done
      ])
    }
  }
}
