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
import type { LibraryLocation } from '@open-pencil/scene-graph'

import { libraryKey } from '@/app/libraries/keys'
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
 * The newest version of a library this machine has read from one place, keyed by the place and the
 * library (`latestKey`). Entries written before libraries lived in documents are keyed by the
 * library alone and say which source they came from; nothing reads them now.
 */
type StoredLibrarySummary = LibrarySummary & { cachedFrom?: string }

interface StoredLibraryRevision {
  libraryId: string
  revisionId: string
  revision: SerializedComponentLibraryRevision
  /** The checksum of the file it was read from; none for one read from a document. */
  checksum?: string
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
  /** The checksum of the file each version was read from, for one kept again without it. */
  readonly #checksums = new WeakMap<ComponentLibraryRevision, string>()

  constructor(databaseName = DATABASE_NAME) {
    this.#database = connectAppDatabase({ ...libraryDatabase, name: databaseName })
  }

  /**
   * A version read before, or, without `revisionId`, the newest read of the library at `place`:
   * two places can publish libraries of the same ID, and one's newest never stands in for the
   * other's.
   */
  async getRevision(
    libraryId: string,
    revisionId?: string,
    place?: LibraryLocation
  ): Promise<ComponentLibraryRevision> {
    const database = await this.#database.open()
    const resolvedRevisionId =
      revisionId ??
      (place && (await database.get('latest', latestKey(place, libraryId)))?.latestRevisionId)
    const stored = resolvedRevisionId
      ? await database.get('revisions', [libraryId, resolvedRevisionId])
      : undefined
    if (!stored)
      throw new Error(`Library revision not found: ${libraryId}/${revisionId ?? 'latest'}`)
    return deserializeLibraryRevision(stored.revision)
  }

  /** A version read before from the file with `checksum`, or null. */
  async getRevisionOfFile(
    libraryId: string,
    revisionId: string,
    checksum: string
  ): Promise<ComponentLibraryRevision | null> {
    const database = await this.#database.open()
    const stored = await database.get('revisions', [libraryId, revisionId])
    if (stored?.checksum !== checksum) return null
    const revision = deserializeLibraryRevision(stored.revision)
    this.#checksums.set(revision, checksum)
    return revision
  }

  /** Closes this machine's connection to the cache; the next read opens it again. */
  close(): Promise<void> {
    return this.#database.close()
  }

  /**
   * Keeps a version read from its library, and with `latestAt` as the newest read there.
   * `checksum` is that of the file it was read from.
   */
  async cacheRevision(
    revision: ComponentLibraryRevision,
    latestAt: LibraryLocation | null = null,
    checksum = this.#checksums.get(revision)
  ): Promise<void> {
    if (checksum) this.#checksums.set(revision, checksum)
    const database = await this.#database.open()
    const transaction = database.transaction(['latest', 'revisions'], 'readwrite')
    const manifest = revision.manifest
    await transaction.objectStore('revisions').put({
      libraryId: manifest.libraryId,
      revisionId: manifest.revisionId,
      revision: serializeLibraryRevision(revision),
      checksum
    })
    if (latestAt) {
      await transaction
        .objectStore('latest')
        .put(librarySummary(manifest), latestKey(latestAt, manifest.libraryId))
    }
    await transaction.done
  }
}

/** The key of a library's newest version read at `place`, apart from other places'. */
function latestKey(place: LibraryLocation, libraryId: string): string {
  return libraryKey(place.kind, ...placeFields(place), libraryId)
}

function placeFields(place: LibraryLocation): string[] {
  if (place.kind === 'file') return [place.path]
  if (place.kind === 'bucket') return [place.endpoint, place.bucket, place.documentId]
  if (place.kind === 'cloud') return [place.origin, place.workspaceId]
  return []
}
