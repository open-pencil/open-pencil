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
import type { LibraryRevisionCache } from './cache'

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
  /** The libraries the document uses that the last listing could not read. */
  #unreachable: ReadonlySet<string> = new Set()

  constructor(editor: EditorStore, places: LibraryPlaces, cache: LibraryRevisionCache) {
    this.#editor = editor
    this.#places = places
    this.#cache = cache
  }

  /** Where the document finds `libraryId`: its binding's place, or where it was found. */
  locationOf(libraryId: string): LibraryLocation | undefined {
    return (
      this.#editor.graph.enabledLibraries.get(libraryId)?.location ?? this.#found.get(libraryId)
    )
  }

  get unreachable(): ReadonlySet<string> {
    return this.#unreachable
  }

  async listLibraries(): Promise<LibrarySummary[]> {
    const located = await this.#places.discover(this.#editor)
    const found = new Map(located.map(({ summary, location }) => [summary.libraryId, location]))
    const summaries = new Map(located.map(({ summary }) => [summary.libraryId, summary]))
    const unreachable = new Set<string>()
    for (const binding of this.#editor.graph.enabledLibraries.values()) {
      const { libraryId, location: own } = binding
      // A library the document places itself is read there, even where another place lists it.
      if (own ? isEqual(own, found.get(libraryId)) : summaries.has(libraryId)) continue
      const summary = own ? await this.#readSummary(libraryId, own) : null
      if (!summary) unreachable.add(libraryId)
      summaries.set(libraryId, summary ?? rememberedSummary(binding))
    }
    this.#found = found
    this.#unreachable = unreachable
    return [...summaries.values()]
  }

  async #readSummary(libraryId: string, location: LibraryLocation): Promise<LibrarySummary | null> {
    const catalog = this.#places.catalogFor(this.#editor, location)
    if (!catalog) return null
    try {
      const summaries = await catalog.listLibraries()
      return summaries.find((summary) => summary.libraryId === libraryId) ?? null
    } catch (error) {
      console.warn('[Libraries] Library unavailable', libraryId, error)
      return null
    }
  }

  async getRevision(libraryId: string, revisionId?: string): Promise<ComponentLibraryRevision> {
    const location = this.locationOf(libraryId)
    const catalog = location && this.#places.catalogFor(this.#editor, location)
    if (catalog) {
      try {
        const revision = await catalog.getRevision(libraryId, revisionId)
        await this.#cache.cacheRevision(revision, revisionId === undefined)
        return revision
      } catch (error) {
        if (isLibraryRevisionIntegrityError(error)) throw error
        console.warn('[Libraries] Library version unavailable, reading a kept one', error)
      }
    }
    return this.#cache.getRevision(libraryId, revisionId)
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
