import {
  throughCommunityRoute,
  type CloudAPIClient,
  type CloudObjectFetch
} from '@open-pencil/cloud/client'
import type {
  ComponentLibraryRevision,
  HeldLibraryRevision,
  LibraryCatalog,
  LibrarySummary,
  PublishLibraryInput
} from '@open-pencil/core/library'

import { cloudLibrarySummary, readCloudLibraryRevision } from './cloud'

/** A Cloud server's community gallery, reached without an account, and its API's address. */
export type CommunityLibraryServer = {
  client: Pick<CloudAPIClient, 'listCommunityLibraries' | 'getCommunityLibrary'>
  apiURL: string
}

export type CommunityLibraryCatalogTarget = {
  /** The gallery's server, found when the catalog is first read; null for one without a gallery. */
  connect(): Promise<CommunityLibraryServer | null>
  objectFetch: CloudObjectFetch
}

/** Gallery libraries are the gallery's to publish; a document only uses them. */
export class CommunityLibraryReadOnlyError extends Error {
  constructor(libraryId: string) {
    super(`The community library “${libraryId}” is published by the community gallery`)
    this.name = 'CommunityLibraryReadOnlyError'
  }
}

/**
 * The libraries a Cloud server's community gallery publishes, which any document may use
 * read-only, with updates as the gallery publishes new revisions. Their files are read through the
 * gallery's own route, which answers any origin and the desktop app.
 */
export class CommunityLibraryCatalog implements LibraryCatalog {
  readonly #target: CommunityLibraryCatalogTarget
  #server: Promise<CommunityLibraryServer | null> | null = null

  constructor(target: CommunityLibraryCatalogTarget) {
    this.#target = target
  }

  #connect(): Promise<CommunityLibraryServer | null> {
    if (!this.#server) {
      const server = this.#target.connect()
      this.#server = server
      // A server that could not be reached is asked again next time.
      server.catch(() => {
        if (this.#server === server) this.#server = null
      })
    }
    return this.#server
  }

  async listLibraries(): Promise<LibrarySummary[]> {
    const server = await this.#connect()
    if (!server) return []
    return (await server.client.listCommunityLibraries()).map((library) =>
      library.license
        ? { ...cloudLibrarySummary(library), license: library.license }
        : cloudLibrarySummary(library)
    )
  }

  async getRevision(
    libraryId: string,
    revisionId?: string,
    held?: HeldLibraryRevision
  ): Promise<ComponentLibraryRevision> {
    const server = await this.#connect()
    if (!server) throw new Error('This server has no community gallery')
    const { client, apiURL } = server
    const download = await client.getCommunityLibrary(libraryId, revisionId)
    return readCloudLibraryRevision(
      libraryId,
      throughCommunityRoute(download, apiURL),
      this.#target.objectFetch,
      held
    )
  }

  async publishRevision(input: PublishLibraryInput): Promise<ComponentLibraryRevision> {
    throw new CommunityLibraryReadOnlyError(input.libraryId)
  }
}
