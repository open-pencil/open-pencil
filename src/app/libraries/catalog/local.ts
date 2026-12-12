import { omit } from 'es-toolkit'
import type { DBSchema, IDBPObjectStore } from 'idb'

import {
  assertPublishesOnLatest,
  createLibraryRevision,
  deserializeLibraryRevision,
  librarySummary,
  serializeLibraryRevision
} from '@open-pencil/core/library'
import type {
  ComponentLibraryManifest,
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

/**
 * A revision as this browser keeps it. Sources can publish the same revision, whose ID covers only
 * its content, under their own names, descriptions, and dates: `manifests` keeps each source's, the
 * one this browser published as `local`, and `revision` holds the last one written.
 */
interface StoredLibraryRevision {
  libraryId: string
  revisionId: string
  revision: SerializedComponentLibraryRevision
  manifests?: Record<string, ComponentLibraryManifest>
}

/** The source of the libraries this browser publishes, as `manifests` names it. */
const OWN_SOURCE = 'local'

/** Keeps `revision` as read from or published to `source`, beside the manifests other sources gave it. */
async function putRevision(
  revisions: IDBPObjectStore<
    LocalLibraryDatabase,
    ['latest', 'revisions'],
    'revisions',
    'readwrite'
  >,
  revision: SerializedComponentLibraryRevision,
  source: string
): Promise<void> {
  const { libraryId, revisionId } = revision.manifest
  const kept = await revisions.get([libraryId, revisionId])
  await revisions.put({
    libraryId,
    revisionId,
    revision,
    manifests: { ...kept?.manifests, [source]: revision.manifest }
  })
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

  /** A revision as `source` published it, by default as this browser did. */
  async getRevision(
    libraryId: string,
    revisionId?: string,
    source: string = OWN_SOURCE
  ): Promise<ComponentLibraryRevision> {
    const database = await this.#database.open()
    const resolvedRevisionId =
      revisionId ?? (await database.get('latest', libraryId))?.latestRevisionId
    const stored = resolvedRevisionId
      ? await database.get('revisions', [libraryId, resolvedRevisionId])
      : undefined
    if (!stored)
      throw new Error(`Library revision not found: ${libraryId}/${revisionId ?? 'latest'}`)
    const manifest = stored.manifests?.[source] ?? stored.revision.manifest
    return deserializeLibraryRevision({ ...stored.revision, manifest })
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
    await putRevision(
      transaction.objectStore('revisions'),
      serializeLibraryRevision(revision),
      cachedFrom
    )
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
    await putRevision(transaction.objectStore('revisions'), serializedRevision, OWN_SOURCE)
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
