import { omit } from 'es-toolkit'
import type { DBSchema } from 'idb'

import {
  assertPublishesOnLatest,
  createLibraryRevision,
  deserializeLibraryRevision,
  librarySummary,
  serializeLibraryRevision
} from '@open-pencil/core/library'
import type {
  ComponentLibraryRevision,
  LibraryCatalog,
  LibrarySummary,
  PublishLibraryInput,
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
 * A library's latest revision as this browser keeps it. `cachedFrom` names the source a library
 * published elsewhere was read from, kept so it opens offline but not listed as this browser's.
 * `cachedSummaries` holds the summary last read from each other source, which that source lists
 * and reads while it cannot be reached.
 */
type StoredLibrarySummary = LibrarySummary & {
  cachedFrom?: string
  cachedSummaries?: Record<string, LibrarySummary>
}

/** A stored summary as catalogs list it, without where its copies came from. */
function listedSummary(summary: StoredLibrarySummary): LibrarySummary {
  return omit(summary, ['cachedFrom', 'cachedSummaries'])
}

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

/** The summaries `summary` keeps of other sources, the copy it holds itself included. */
function otherSources(summary: StoredLibrarySummary | undefined): Record<string, LibrarySummary> {
  if (summary?.cachedFrom === undefined) return { ...summary?.cachedSummaries }
  return { ...summary.cachedSummaries, [summary.cachedFrom]: listedSummary(summary) }
}

/** What `summary` says `source` held when last read, or nothing when it was never read from there. */
function summaryFrom(summary: StoredLibrarySummary, source: string): LibrarySummary | undefined {
  if (summary.cachedFrom === source) return listedSummary(summary)
  return summary.cachedSummaries?.[source]
}

export class LocalLibraryCatalog implements LibraryCatalog {
  readonly #database: AppDatabase<LocalLibraryDatabase>

  constructor(databaseName = DATABASE_NAME) {
    this.#database = connectAppDatabase({ ...libraryDatabase, name: databaseName })
  }

  /** Every library this browser keeps, its own and those cached from other sources. */
  async listLibraries(): Promise<LibrarySummary[]> {
    const stored = await (await this.#database.open()).getAll('latest')
    return stored.map(listedSummary)
  }

  /** The libraries published in this browser, leaving out those only cached from elsewhere. */
  async listOwnLibraries(): Promise<LibrarySummary[]> {
    const stored = await (await this.#database.open()).getAll('latest')
    return stored.flatMap((summary) => (summary.cachedFrom ? [] : [listedSummary(summary)]))
  }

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

  /** The libraries last read from `source`, as it listed them, for while it cannot be reached. */
  async listCachedLibraries(source: string): Promise<LibrarySummary[]> {
    const stored = await (await this.#database.open()).getAll('latest')
    return stored.flatMap((summary) => summaryFrom(summary, source) ?? [])
  }

  /** The summary of `libraryId` last read from `source`, or none when it was never read there. */
  async cachedSummary(libraryId: string, source: string): Promise<LibrarySummary | undefined> {
    const kept = await (await this.#database.open()).get('latest', libraryId)
    return kept && summaryFrom(kept, source)
  }

  /** Keeps a revision read from `cachedFrom`, and with `updateLatest` as its library's latest. */
  async cacheRevision(
    revision: ComponentLibraryRevision,
    cachedFrom: string,
    updateLatest = true
  ): Promise<void> {
    const database = await this.#database.open()
    const transaction = database.transaction(['latest', 'revisions'], 'readwrite')
    const manifest = revision.manifest
    await transaction.objectStore('revisions').put({
      libraryId: manifest.libraryId,
      revisionId: manifest.revisionId,
      revision: serializeLibraryRevision(revision)
    })
    if (updateLatest) {
      const latest = transaction.objectStore('latest')
      const kept: StoredLibrarySummary | undefined = await latest.get(manifest.libraryId)
      // A library published here keeps the revision published here as its latest, so publishing
      // here again follows it, never what another source holds.
      // A copy from another source replaces the one held, whose summary stays for its source.
      const next: StoredLibrarySummary =
        kept === undefined || kept.cachedFrom !== undefined
          ? {
              ...librarySummary(manifest),
              cachedFrom,
              cachedSummaries: omit(otherSources(kept), [cachedFrom])
            }
          : {
              ...kept,
              cachedSummaries: { ...kept.cachedSummaries, [cachedFrom]: librarySummary(manifest) }
            }
      await latest.put(next, manifest.libraryId)
    }
    await transaction.done
  }

  async publishRevision(input: PublishLibraryInput): Promise<ComponentLibraryRevision> {
    const revision = await createLibraryRevision(input)
    const serializedRevision = serializeLibraryRevision(revision)
    const database = await this.#database.open()
    const transaction = database.transaction(['latest', 'revisions'], 'readwrite')
    const latest = await transaction.objectStore('latest').get(input.libraryId)
    // A copy cached from another source is not this browser's, so it is published over.
    const own = latest?.cachedFrom === undefined ? latest : undefined
    try {
      assertPublishesOnLatest(input.previousRevisionId, own?.latestRevisionId)
    } catch (error) {
      transaction.abort()
      throw error
    }
    const manifest = revision.manifest
    await transaction.objectStore('revisions').put({
      libraryId: manifest.libraryId,
      revisionId: manifest.revisionId,
      revision: serializedRevision
    })
    // What other sources hold stays known, a copy this publish replaces included.
    await transaction
      .objectStore('latest')
      .put(
        { ...librarySummary(manifest), cachedSummaries: otherSources(latest) },
        manifest.libraryId
      )
    await transaction.done
    return revision
  }
}
