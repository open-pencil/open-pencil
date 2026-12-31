import { isEqual } from 'es-toolkit'

import {
  isLibraryRevisionIntegrityError,
  type ComponentLibraryRevision,
  type LibraryCatalog,
  type LibrarySummary
} from '@open-pencil/core/library'
import type { ComponentCatalog } from '@open-pencil/core/tools'
import type { EnabledLibraryBinding, LibraryLocation } from '@open-pencil/scene-graph'

import type { EditorStore } from '@/app/editor/session'
import type { LibraryService } from '@/app/libraries/service'

import type { LibraryPlaces } from '../places'
import { libraryFileFor, libraryFileIdentity } from '../places/files'
import type { LibraryRevisionCache } from './cache'
import { LibraryAccessError, LibraryFileMissingError } from './library-document'

/**
 * Why a document can't read a library it uses: the app may not read its file yet, the file is not
 * where the document says, the document can't reach that kind of place (a file from a bucket
 * document, another workspace, a bucket not set up here), or the place can't be read now.
 */
export type LibraryProblem = 'access' | 'missing' | 'elsewhere' | 'unavailable'

function problemOf(error: unknown): LibraryProblem {
  if (error instanceof LibraryAccessError) return 'access'
  if (error instanceof LibraryFileMissingError) return 'missing'
  return 'unavailable'
}

/** How a document lists a library it uses but can't read now: as its binding remembers it. */
function rememberedSummary(binding: EnabledLibraryBinding): LibrarySummary {
  return {
    libraryId: binding.libraryId,
    name: binding.name ?? binding.libraryId,
    latestRevisionId: binding.revisionId,
    publishedAt: '',
    assetCount: binding.assets?.length ?? 0
  }
}

/**
 * One document's libraries. Each is read where the document's binding says it is, or, for one it
 * does not use yet, where Browse libraries found it; a version that can't be read there comes from
 * the versions this machine has read before.
 */
export class DocumentLibraryCatalog implements LibraryCatalog {
  readonly #editor: EditorStore
  readonly #places: LibraryPlaces
  readonly #cache: LibraryRevisionCache
  /** Where the last listing found each library, for those the document does not place itself. */
  #found = new Map<string, LibraryLocation>()
  /** The libraries the document uses that the last listing could not read, and why. */
  #unreachable: ReadonlyMap<string, LibraryProblem> = new Map()
  /** Counts listings, so one that finishes after a later one leaves what that found. */
  #listings = 0

  constructor(editor: EditorStore, places: LibraryPlaces, cache: LibraryRevisionCache) {
    this.#editor = editor
    this.#places = places
    this.#cache = cache
  }

  /**
   * Where the document finds `libraryId`: its binding's place, or where it was found, a library
   * file named from the document's folder as it is now, though it was saved elsewhere since.
   */
  locationOf(libraryId: string): LibraryLocation | undefined {
    const own = this.#editor.graph.enabledLibraries.get(libraryId)?.location
    if (own) return own
    const found = this.#found.get(libraryId)
    return found?.kind === 'file' ? libraryFileFor(this.#editor, found) : found
  }

  get editor(): EditorStore {
    return this.#editor
  }

  get unreachable(): ReadonlyMap<string, LibraryProblem> {
    return this.#unreachable
  }

  async listLibraries(): Promise<LibrarySummary[]> {
    const listing = ++this.#listings
    const located = await this.#places.discover(this.#editor)
    const found = new Map(located.map(({ summary, location }) => [summary.libraryId, location]))
    const summaries = new Map(located.map(({ summary }) => [summary.libraryId, summary]))
    const unreachable = new Map<string, LibraryProblem>()
    for (const binding of this.#editor.graph.enabledLibraries.values()) {
      const { libraryId, location: own } = binding
      // A library the document places itself is read there, even where another place lists it. A
      // library file or bucket document is read whatever lists it: the files this computer knows
      // and the bucket's notes are remembered, not read, so one moved or deleted is only found
      // missing by reading it.
      const remembered = own?.kind === 'file' || own?.kind === 'bucket'
      const listedThere = own && !remembered && isEqual(own, found.get(libraryId))
      if (own ? listedThere : summaries.has(libraryId)) continue
      const read = own ? await this.#readSummary(libraryId, own) : 'missing'
      if (typeof read === 'string') unreachable.set(libraryId, read)
      summaries.set(libraryId, typeof read === 'string' ? rememberedSummary(binding) : read)
    }
    if (listing === this.#listings) {
      // Library files are kept as the files themselves, not as the document names them now.
      this.#found = new Map(
        [...found].map(([id, location]) => [
          id,
          location.kind === 'file' ? libraryFileIdentity(this.#editor, location) : location
        ])
      )
      this.#unreachable = unreachable
    }
    return [...summaries.values()]
  }

  async #readSummary(
    libraryId: string,
    location: LibraryLocation
  ): Promise<LibrarySummary | LibraryProblem> {
    const catalog = this.#places.catalogFor(this.#editor, location, libraryId)
    if (!catalog) return 'elsewhere'
    try {
      const summaries = await catalog.listLibraries()
      return summaries.find((summary) => summary.libraryId === libraryId) ?? 'missing'
    } catch (error) {
      console.warn('[Libraries] Library unavailable', libraryId, error)
      return problemOf(error)
    }
  }

  /** Where the newest version read at `location` is kept: a library file's by the file itself. */
  #keptAt(location: LibraryLocation | undefined): LibraryLocation | undefined {
    return location?.kind === 'file' ? libraryFileIdentity(this.#editor, location) : location
  }

  /**
   * Keeps `revision`, read at `location` outside this catalog, as a picked library file is, as the
   * newest read there, so the document finds it on this computer while the place can't be read.
   */
  async keepLatest(revision: ComponentLibraryRevision, location: LibraryLocation): Promise<void> {
    await this.#keep(revision, this.#keptAt(location))
  }

  /** Keeping a version is only for later; one read stands even when it can't be kept. */
  async #keep(
    revision: ComponentLibraryRevision,
    latestAt: LibraryLocation | null | undefined,
    checksum?: string
  ) {
    await this.#cache
      .cacheRevision(revision, latestAt ?? null, checksum)
      .catch((error: unknown) => {
        console.warn('[Libraries] Could not keep a library version read', error)
      })
  }

  async getRevision(libraryId: string, revisionId?: string): Promise<ComponentLibraryRevision> {
    const location = this.locationOf(libraryId)
    const keptAt = this.#keptAt(location)
    const catalog = location && this.#places.catalogFor(this.#editor, location, libraryId)
    if (catalog) {
      let revision: ComponentLibraryRevision | undefined
      const own: { held: ComponentLibraryRevision | null; checksum?: string } = { held: null }
      try {
        revision = await catalog.getRevision(libraryId, revisionId, async (id, checksum) => {
          own.checksum = checksum
          own.held = await this.#held(libraryId, id, checksum)
          return own.held
        })
      } catch (error) {
        if (isLibraryRevisionIntegrityError(error)) throw error
        console.warn('[Libraries] Library version unavailable, reading a kept one', error)
      }
      if (revision) {
        // One this computer holds is written again only to be its place's newest.
        if (revision !== own.held || revisionId === undefined)
          await this.#keep(revision, revisionId === undefined ? keptAt : null, own.checksum)
        return revision
      }
    }
    return this.#keptRevision(libraryId, revisionId, keptAt)
  }

  /** The version this computer holds of the file with `checksum`; null for one it can't read back. */
  async #held(
    libraryId: string,
    revisionId: string,
    checksum: string
  ): Promise<ComponentLibraryRevision | null> {
    try {
      return await this.#cache.getRevisionOfFile(libraryId, revisionId, checksum)
    } catch {
      return null
    }
  }

  /**
   * A version this computer kept, or, for the newest of a library none was kept for here, as when
   * the document only inserted from it by version, the version the document uses: turned off and
   * on again while its place can't be read, it turns on as it was.
   */
  async #keptRevision(
    libraryId: string,
    revisionId: string | undefined,
    keptAt: LibraryLocation | undefined
  ): Promise<ComponentLibraryRevision> {
    try {
      return await this.#cache.getRevision(libraryId, revisionId, keptAt)
    } catch (error) {
      const bound = this.#editor.graph.enabledLibraries.get(libraryId)?.revisionId
      if (revisionId !== undefined || !bound) throw error
      return this.#cache.getRevision(libraryId, bound)
    }
  }

  publishRevision(): Promise<ComponentLibraryRevision> {
    return Promise.reject(new Error('A library publishes from its own document'))
  }
}

/**
 * The catalog the tools of `editor`'s document use: it lists and inserts components in that
 * document, whichever document another tool call or tab used the service for since.
 */
export function documentCatalog(service: LibraryService, editor: EditorStore): ComponentCatalog {
  return {
    listLibraries: () => service.catalogOf(editor).listLibraries(),
    listComponents: (input) => service.listComponents(input, editor),
    insertComponent: (input) => service.insertComponent(input, editor)
  }
}
