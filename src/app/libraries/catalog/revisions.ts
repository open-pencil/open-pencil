import type {
  ComponentLibraryRevision,
  LibraryCatalog,
  LibrarySummary
} from '@open-pencil/core/library'
import type { EnabledLibraryBinding } from '@open-pencil/scene-graph'

/**
 * The library revisions read so far, by library and revision. A revision never changes once
 * published, so one read from any document's catalog serves every document after it.
 */
export class LibraryRevisions {
  readonly #revisions = new Map<string, ComponentLibraryRevision>()

  async read(
    catalog: LibraryCatalog,
    libraryId: string,
    revisionId?: string
  ): Promise<ComponentLibraryRevision> {
    if (revisionId) {
      const kept = this.#revisions.get(key(libraryId, revisionId))
      if (kept) return kept
    }
    const revision = await catalog.getRevision(libraryId, revisionId)
    this.keep(revision)
    return revision
  }

  /**
   * The version of a library a document uses, or, where that one can't be read, as on a machine
   * that never cached it from a library that keeps only its latest, the latest; null when neither
   * can be read, and the document draws from the copies it holds.
   */
  async readInUse(
    catalog: LibraryCatalog,
    binding: EnabledLibraryBinding,
    summaries: readonly LibrarySummary[]
  ): Promise<ComponentLibraryRevision | null> {
    const latestId = summaries.find(
      (summary) => summary.libraryId === binding.libraryId
    )?.latestRevisionId
    const candidates = [
      binding.revisionId,
      ...(latestId && latestId !== binding.revisionId ? [latestId] : [])
    ]
    for (const revisionId of candidates) {
      try {
        return await this.read(catalog, binding.libraryId, revisionId)
      } catch (error) {
        unavailable(binding, revisionId, error)
      }
    }
    return null
  }

  /** The version of a library a document uses, or null when it can't be read. */
  async readKept(
    catalog: LibraryCatalog,
    binding: EnabledLibraryBinding
  ): Promise<ComponentLibraryRevision | null> {
    try {
      return await this.read(catalog, binding.libraryId, binding.revisionId)
    } catch (error) {
      unavailable(binding, binding.revisionId, error)
      return null
    }
  }

  keep(revision: ComponentLibraryRevision): void {
    this.#revisions.set(key(revision.manifest.libraryId, revision.manifest.revisionId), revision)
  }
}

function key(libraryId: string, revisionId: string): string {
  return `${libraryId}\u0000${revisionId}`
}

function unavailable(binding: EnabledLibraryBinding, revisionId: string, error: unknown): void {
  console.warn('[Libraries] Library version unavailable', binding.libraryId, revisionId, error)
}
