import {
  isLibraryRevisionIntegrityError,
  type ComponentLibraryRevision,
  type LibraryCatalog,
  type LibrarySummary,
  type PublishLibraryInput
} from '@open-pencil/core/library'
import { DEADLINE_MS, withDeadline } from '@open-pencil/std/timing'

import type { LibraryPublicationState } from './cloud'
import type { LocalLibraryCatalog } from './local'

/** Where libraries come from: this browser, the storage bucket set up, or a Cloud workspace. */
export type LibraryCatalogSource = 'local' | 'storage' | 'cloud'

export class RoutedLibraryCatalog implements LibraryCatalog {
  readonly #local: LocalLibraryCatalog
  #remote: LibraryCatalog | null = null
  #source: LibraryCatalogSource = 'local'
  /** The community gallery's libraries, listed beside whichever source is chosen. */
  #community: LibraryCatalog | null = null
  /** The libraries the last listing took from the community gallery, which it reads them from. */
  #communityIds: ReadonlySet<string> = new Set()
  /** Counts listings, so only the newest says where gallery libraries are read from. */
  #listings = 0

  constructor(local: LocalLibraryCatalog) {
    this.#local = local
  }

  /**
   * This catalog as one document reads it while the source is a Cloud workspace: that document's
   * workspace, or this browser's libraries outside one, beside the same community gallery.
   */
  forWorkspace(remote: LibraryCatalog | null): RoutedLibraryCatalog {
    const view = new RoutedLibraryCatalog(this.#local)
    view.#community = this.#community
    view.#communityIds = this.#communityIds
    if (remote) view.useRemote('cloud', remote)
    return view
  }

  get source(): LibraryCatalogSource {
    return this.#source
  }

  /** The libraries the last listing took from the community gallery. */
  get communityLibraryIds(): ReadonlySet<string> {
    return this.#communityIds
  }

  useLocal(): void {
    this.#source = 'local'
  }

  useRemote(source: Exclude<LibraryCatalogSource, 'local'>, remote: LibraryCatalog): void {
    this.#remote = remote
    this.#source = source
  }

  useCommunity(community: LibraryCatalog | null): void {
    this.#community = community
    if (!community) this.#communityIds = new Set()
  }

  async listLibraries(): Promise<LibrarySummary[]> {
    const listing = ++this.#listings
    const [chosen, community] = await Promise.all([this.#listChosen(), this.#listCommunity()])
    // A library of the chosen source keeps its ID, which a gallery library cannot take from it.
    const chosenIds = new Set(chosen.map((library) => library.libraryId))
    const shown = community.filter((library) => !chosenIds.has(library.libraryId))
    if (listing === this.#listings) {
      this.#communityIds = new Set(shown.map((library) => library.libraryId))
    }
    return [...chosen, ...shown]
  }

  /** The chosen source's catalog, when it is not this browser's. */
  #chosenRemote(): LibraryCatalog | null {
    return this.#source === 'local' ? null : this.#remote
  }

  async #listChosen(): Promise<LibrarySummary[]> {
    // Taken before the wait, so a switch meanwhile does not answer for the source read.
    const source = this.#source
    const remote = this.#chosenRemote()
    if (!remote) return this.#local.listOwnLibraries()
    try {
      return await remote.listLibraries()
    } catch (error) {
      console.warn('[Libraries] Remote catalog unavailable, using cached libraries', error)
      return this.#local.listCachedLibraries(source)
    }
  }

  /**
   * The gallery's libraries, or none while it cannot be reached, so the chosen source still shows;
   * a document's gallery libraries then read the revisions it uses from the cache.
   */
  async #listCommunity(): Promise<LibrarySummary[]> {
    const community = this.#community
    if (!community) return []
    try {
      return await withDeadline(DEADLINE_MS.request, () => community.listLibraries())
    } catch (error) {
      console.warn('[Libraries] Community libraries unavailable', error)
      return []
    }
  }

  async getRevision(libraryId: string, revisionId?: string): Promise<ComponentLibraryRevision> {
    const fromCommunity = this.#communityIds.has(libraryId)
    const remote = fromCommunity ? this.#community : this.#chosenRemote()
    if (!remote) return this.#local.getRevision(libraryId, revisionId)
    // Taken before the wait, so a switch meanwhile does not answer for the source read.
    const source = fromCommunity ? 'community' : this.#source
    try {
      const revision = await remote.getRevision(libraryId, revisionId)
      // A gallery revision is cached for reading again, never listed as one of this browser's.
      await this.#local.cacheRevision(revision, source, !fromCommunity && revisionId === undefined)
      return revision
    } catch (error) {
      if (isLibraryRevisionIntegrityError(error)) throw error
      // The latest is the one last read from that source, never one read elsewhere.
      const resolved =
        revisionId ?? (await this.#local.cachedSummary(libraryId, source))?.latestRevisionId
      if (!resolved) throw error
      console.warn('[Libraries] Remote revision unavailable, using cached revision', error)
      return this.#local.getRevision(libraryId, resolved, source)
    }
  }

  /**
   * Who holds `libraryId` where libraries are kept per document, as in a Cloud workspace; null for
   * catalogs that keep none, where only the source document's own record says.
   */
  async publicationState(libraryId: string): Promise<LibraryPublicationState | null> {
    if (this.#source === 'local' || !this.#remote) return null
    const remote: LibraryCatalog & {
      publicationState?(libraryId: string): Promise<LibraryPublicationState>
    } = this.#remote
    return remote.publicationState ? remote.publicationState(libraryId) : null
  }

  /**
   * The newest revision of `libraryId` the chosen source holds, never a copy cached from elsewhere
   * or the community gallery's; null where it holds none.
   */
  async latestRevisionId(libraryId: string): Promise<string | null> {
    const remote = this.#chosenRemote()
    const libraries = remote ? await remote.listLibraries() : await this.#local.listOwnLibraries()
    return libraries.find((library) => library.libraryId === libraryId)?.latestRevisionId ?? null
  }

  async publishRevision(input: PublishLibraryInput): Promise<ComponentLibraryRevision> {
    // Taken before the wait, so a switch meanwhile does not file the revision under another source.
    const source = this.#source
    const remote = this.#chosenRemote()
    if (!remote) return this.#local.publishRevision(input)
    const revision = await remote.publishRevision(input)
    await this.#local.cacheRevision(revision, source)
    return revision
  }
}
