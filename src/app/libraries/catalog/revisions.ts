import type { ComponentLibraryRevision, LibraryCatalog } from '@open-pencil/core/library'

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

  keep(revision: ComponentLibraryRevision): void {
    this.#revisions.set(key(revision.manifest.libraryId, revision.manifest.revisionId), revision)
  }
}

function key(libraryId: string, revisionId: string): string {
  return `${libraryId}\u0000${revisionId}`
}
