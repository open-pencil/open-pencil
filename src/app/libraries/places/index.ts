import type { LibraryCatalog, LibrarySummary } from '@open-pencil/core/library'
import type { LibraryLocation } from '@open-pencil/scene-graph'
import { DEADLINE_MS, withDeadline } from '@open-pencil/std/timing'

import type { EditorStore } from '@/app/editor/session'

import { bucketLibraries, bucketLibraryCatalog, documentBucket, inBucket } from './bucket'
import {
  fileLocation,
  knownLibraryFiles,
  libraryFileCatalog,
  libraryFilePath,
  usesLibraryFiles
} from './files'

/** A library and where a document finds it. */
export interface LocatedLibrary {
  summary: LibrarySummary
  location: LibraryLocation
}

export type CloudLocation = Extract<LibraryLocation, { kind: 'cloud' }>

/** The libraries of the Cloud workspace a document is in, and where they are. */
export interface WorkspaceLibraries {
  catalog: LibraryCatalog
  location: CloudLocation
}

function sameWorkspace(first: CloudLocation, second: CloudLocation): boolean {
  return first.origin === second.origin && first.workspaceId === second.workspaceId
}

/**
 * Where a document finds libraries: in its own Cloud workspace, its own bucket, or, on the
 * desktop, in files, and in the community gallery wherever it is. A document reaches only
 * libraries kept the way it is kept, so a library it uses is found the same on every machine.
 */
export class LibraryPlaces {
  #workspace: (editor: EditorStore) => WorkspaceLibraries | null = () => null
  #community: LibraryCatalog | null = null

  /** How Cloud names a document's workspace libraries; a build without Cloud never registers it. */
  useWorkspaces(read: (editor: EditorStore) => WorkspaceLibraries | null): void {
    this.#workspace = read
  }

  /** The community gallery, which Cloud registers when it starts. */
  useCommunity(catalog: LibraryCatalog | null): void {
    this.#community = catalog
  }

  workspaceOf(editor: EditorStore): WorkspaceLibraries | null {
    return this.#workspace(editor)
  }

  /** The catalog a library at `location` is read from for `editor`'s document; null out of reach. */
  catalogFor(editor: EditorStore, location: LibraryLocation): LibraryCatalog | null {
    if (location.kind === 'community') return this.#community
    if (location.kind === 'cloud') {
      const workspace = this.#workspace(editor)
      return workspace && sameWorkspace(workspace.location, location) ? workspace.catalog : null
    }
    if (location.kind === 'bucket') {
      const bucket = documentBucket(editor)
      return bucket && inBucket(bucket, location) ? bucketLibraryCatalog(bucket, location) : null
    }
    if (!usesLibraryFiles(editor)) return null
    const path = libraryFilePath(editor, location)
    return path ? libraryFileCatalog(path) : null
  }

  /**
   * The libraries `editor`'s document can turn on: its workspace's, its bucket's, the library
   * files this machine knows, and the community gallery's. A place that can't be read now lists
   * none; a library listed by two places keeps the first.
   */
  async discover(editor: EditorStore): Promise<LocatedLibrary[]> {
    const workspace = this.#workspace(editor)
    const bucket = documentBucket(editor)
    const community = this.#community
    const found = await Promise.all([
      listed('workspace', async () =>
        workspace
          ? (await workspace.catalog.listLibraries()).map((summary) => ({
              summary,
              location: workspace.location
            }))
          : []
      ),
      listed('bucket', async () => (bucket ? bucketLibraries(bucket) : [])),
      listed('files', async () =>
        usesLibraryFiles(editor)
          ? knownLibraryFiles().map(({ path, summary }) => ({
              summary,
              location: fileLocation(editor, path)
            }))
          : []
      ),
      listed('community', async () =>
        community
          ? (await withDeadline(DEADLINE_MS.request, () => community.listLibraries())).map(
              (summary) => ({ summary, location: { kind: 'community' } as const })
            )
          : []
      )
    ])
    const seen = new Set<string>()
    return found.flat().filter(({ summary }) => {
      if (seen.has(summary.libraryId)) return false
      seen.add(summary.libraryId)
      return true
    })
  }
}

async function listed(
  place: string,
  list: () => Promise<LocatedLibrary[]>
): Promise<LocatedLibrary[]> {
  try {
    return await list()
  } catch (error) {
    console.warn(`[Libraries] ${place} libraries unavailable`, error)
    return []
  }
}
