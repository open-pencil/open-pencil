import type { ComponentLibraryManifest, LibrarySummary } from './types'

/** How a catalog lists a library, from the manifest of the revision that is its latest. */
export function librarySummary(manifest: ComponentLibraryManifest): LibrarySummary {
  return {
    libraryId: manifest.libraryId,
    name: manifest.name,
    latestRevisionId: manifest.revisionId,
    publishedAt: manifest.publishedAt,
    assetCount: manifest.assets.length
  }
}

/** A publication built on a revision that is no longer the library's latest. */
export class LibraryRevisionConflictError extends Error {
  constructor() {
    super('Library revision conflict: latest revision has changed')
    this.name = 'LibraryRevisionConflictError'
  }
}

/**
 * Refuses a publication unless it builds on the library's latest revision, or on none for a
 * library not published yet, so two publishers cannot both replace the same revision.
 */
export function assertPublishesOnLatest(
  previousRevisionId: string | null | undefined,
  latestRevisionId: string | null | undefined
): void {
  if ((previousRevisionId ?? null) !== (latestRevisionId ?? null)) {
    throw new LibraryRevisionConflictError()
  }
}
