import type { DBSchema } from 'idb'

import {
  deserializeLibraryRevision,
  librarySummary,
  serializeLibraryRevision
} from '@open-pencil/core/library'
import type {
  ComponentLibraryRevision,
  LibrarySummary,
  SerializedComponentLibraryRevision
} from '@open-pencil/core/library'

import {
  APP_DATABASE_NAMES,
  connectAppDatabase,
  defineAppDatabase,
  type AppDatabase
} from '@/app/storage/idb'

const DATABASE_NAME = APP_DATABASE_NAMES.libraries

const libraryDatabase = defineAppDatabase<LocalLibraryDatabase>({
  name: APP_DATABASE_NAMES.libraries,
  version: 2,
  callbacks: {
    upgrade(database, oldVersion, _newVersion, transaction) {
      // Version 1 held libraries of the first library schema, which this one cannot read; they
      // are published again.
      if (oldVersion === 1) {
        void transaction.objectStore('revisions').clear()
        void transaction.objectStore('latest').clear()
      }
      if (!database.objectStoreNames.contains('revisions')) {
        const revisions = database.createObjectStore('revisions', {
          keyPath: ['libraryId', 'revisionId']
        })
        revisions.createIndex('by-library', 'libraryId')
      }
      if (!database.objectStoreNames.contains('latest')) {
        database.createObjectStore('latest')
      }
    }
  }
})

/**
 * The newest version of a library this machine has read. Entries written before libraries lived
 * in documents also say which source they came from, which nothing reads now.
 */
type StoredLibrarySummary = LibrarySummary & { cachedFrom?: string }

interface StoredLibraryRevision {
  libraryId: string
  revisionId: string
  revision: SerializedComponentLibraryRevision
}

interface LocalLibraryDatabase extends DBSchema {
  revisions: {
    key: [string, string]
    value: StoredLibraryRevision
    indexes: { 'by-library': string }
  }
  latest: {
    key: string
    value: StoredLibrarySummary
  }
}

/**
 * The library versions this machine has read, so a document still draws and inserts from the
 * versions it uses while their library can't be reached. Only a cache: no library lives here.
 */
export class LibraryRevisionCache {
  readonly #database: AppDatabase<LocalLibraryDatabase>

  constructor(databaseName = DATABASE_NAME) {
    this.#database = connectAppDatabase({ ...libraryDatabase, name: databaseName })
  }

  /** A version read before, or, without `revisionId`, the newest read of its library. */
  async getRevision(libraryId: string, revisionId?: string): Promise<ComponentLibraryRevision> {
    const database = await this.#database.open()
    const resolvedRevisionId =
      revisionId ?? (await database.get('latest', libraryId))?.latestRevisionId
    const stored = resolvedRevisionId
      ? await database.get('revisions', [libraryId, resolvedRevisionId])
      : undefined
    if (!stored)
      throw new Error(`Library revision not found: ${libraryId}/${revisionId ?? 'latest'}`)
    return deserializeLibraryRevision(stored.revision)
  }

  /** Keeps a version read from its library, and with `updateLatest` as its library's newest. */
  async cacheRevision(revision: ComponentLibraryRevision, updateLatest = true): Promise<void> {
    const database = await this.#database.open()
    const transaction = database.transaction(['latest', 'revisions'], 'readwrite')
    const manifest = revision.manifest
    await transaction.objectStore('revisions').put({
      libraryId: manifest.libraryId,
      revisionId: manifest.revisionId,
      revision: serializeLibraryRevision(revision)
    })
    if (updateLatest) {
      await transaction.objectStore('latest').put(librarySummary(manifest), manifest.libraryId)
    }
    await transaction.done
  }
}
