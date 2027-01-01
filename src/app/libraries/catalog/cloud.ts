import {
  CloudAPIError,
  CloudObjectIntegrityError,
  downloadCloudLibrary,
  publishCloudLibrary,
  type CloudAPIClient,
  type CloudObjectFetch
} from '@open-pencil/cloud/client'
import {
  DOCUMENT_VERSION_DESCRIPTION_MAX_LENGTH,
  DOCUMENT_VERSION_NAME_MAX_LENGTH,
  type CloudLibrary,
  type CloudLibraryDownload
} from '@open-pencil/cloud/contract'
import {
  assertPublishesOnLatest,
  createLibraryRevision,
  LibraryRevisionConflictError,
  LibraryRevisionIntegrityError
} from '@open-pencil/core/library'
import type {
  ComponentLibraryRevision,
  HeldLibraryRevision,
  LibraryCatalog,
  LibrarySummary,
  PublishLibraryInput
} from '@open-pencil/core/library'

import { decodeLibraryRevisionFile, encodeLibraryRevisionFile } from './file'

/** The open document a library is published from, on the workspace the catalog lists. */
export type CloudLibraryPublisher = {
  documentId: string
  /** Saves the document and names that state, the version the library is published at. */
  nameVersion(input: { name: string; description: string }): Promise<{ id: string }>
}

export type CloudLibraryCatalogTarget = {
  client: Pick<
    CloudAPIClient,
    'listWorkspaceLibraries' | 'getWorkspaceLibrary' | 'createLibraryUpload' | 'publishLibrary'
  >
  workspaceId: string
  objectFetch: CloudObjectFetch
  /** The document publishing goes to; none when the open document is not in this workspace. */
  publisher: CloudLibraryPublisher | null
}

/** Who holds a library's ID in a catalog that keeps it per document, and its newest revision. */
export type LibraryPublicationState = {
  owner: 'this' | 'other' | 'none'
  revisionId: string | null
}

/** Another document of the workspace is published under the library's ID. */
export class CloudLibraryTakenError extends Error {
  constructor(libraryId: string) {
    super(`Another document in this workspace is published as the library “${libraryId}”`)
    this.name = 'CloudLibraryTakenError'
  }
}

/** A Cloud server's record of a library, as catalogs list it. */
export function cloudLibrarySummary(library: CloudLibrary): LibrarySummary {
  return {
    libraryId: library.libraryId,
    name: library.name,
    latestRevisionId: library.revisionId,
    publishedAt: library.publishedAt,
    assetCount: library.assetCount
  }
}

/**
 * The revision of `libraryId` a Cloud server's download names, read and checked against its
 * checksum and the library asked for. One `held` has from the same file is not parsed and hashed
 * again, which takes far longer than checking the file.
 */
export async function readCloudLibraryRevision(
  libraryId: string,
  download: CloudLibraryDownload,
  objectFetch: CloudObjectFetch,
  held?: HeldLibraryRevision
): Promise<ComponentLibraryRevision> {
  let bytes: Uint8Array
  try {
    bytes = await downloadCloudLibrary(download, objectFetch)
  } catch (error) {
    // A corrupt file is reported as such, never replaced by an older cached revision.
    if (error instanceof CloudObjectIntegrityError)
      throw new LibraryRevisionIntegrityError(error.message, { cause: error })
    throw error
  }
  const { revisionId } = download.library
  return (
    (await held?.(revisionId, download.checksum)) ??
    decodeLibraryRevisionFile(bytes, { libraryId, revisionId })
  )
}

/**
 * The libraries of a Cloud workspace: documents its editors published. Publishing names a version
 * of the open document and records the revision's file on it, so the library's history is the
 * document's.
 */
export class CloudLibraryCatalog implements LibraryCatalog {
  readonly #target: CloudLibraryCatalogTarget

  constructor(target: CloudLibraryCatalogTarget) {
    this.#target = target
  }

  get workspaceId(): string {
    return this.#target.workspaceId
  }

  async listLibraries(): Promise<LibrarySummary[]> {
    const libraries = await this.#target.client.listWorkspaceLibraries(this.#target.workspaceId)
    // One in Trash or taken down is listed for its ID, never to enable.
    return libraries.filter((library) => library.available).map(cloudLibrarySummary)
  }

  async getRevision(
    libraryId: string,
    revisionId?: string,
    held?: HeldLibraryRevision
  ): Promise<ComponentLibraryRevision> {
    const { client, workspaceId, objectFetch } = this.#target
    const download = await client.getWorkspaceLibrary(workspaceId, libraryId, revisionId)
    return readCloudLibraryRevision(libraryId, download, objectFetch, held)
  }

  /** The workspace's document `libraryId` is published from; null for one it lists none of. */
  async documentOf(libraryId: string): Promise<string | null> {
    const { client, workspaceId } = this.#target
    const libraries = await client.listWorkspaceLibraries(workspaceId)
    return libraries.find((library) => library.libraryId === libraryId)?.documentId ?? null
  }

  /**
   * Who holds `libraryId` in the workspace and its newest revision: this catalog's document, after
   * a publish whose answer was lost too, another document, or nobody yet.
   */
  async publicationState(libraryId: string): Promise<LibraryPublicationState> {
    const { client, workspaceId, publisher } = this.#target
    const current = (await client.listWorkspaceLibraries(workspaceId)).find(
      (library) => library.libraryId === libraryId
    )
    if (!current) return { owner: 'none', revisionId: null }
    const owner = publisher && current.documentId === publisher.documentId ? 'this' : 'other'
    return { owner, revisionId: current.revisionId }
  }

  async publishRevision(input: PublishLibraryInput): Promise<ComponentLibraryRevision> {
    const { client, workspaceId, objectFetch, publisher } = this.#target
    if (!publisher) throw new Error('Open the library’s document from this workspace to publish it')
    // Refused before a version is named for it, when the workspace already says so.
    const current = (await client.listWorkspaceLibraries(workspaceId)).find(
      (library) => library.libraryId === input.libraryId
    )
    if (current && current.documentId !== publisher.documentId) {
      throw new CloudLibraryTakenError(input.libraryId)
    }
    assertPublishesOnLatest(input.previousRevisionId, current?.revisionId)
    const revision = await createLibraryRevision(input)
    const { manifest } = revision
    const version = await publisher.nameVersion({
      name: manifest.name.slice(0, DOCUMENT_VERSION_NAME_MAX_LENGTH),
      description: manifest.description.slice(0, DOCUMENT_VERSION_DESCRIPTION_MAX_LENGTH)
    })
    try {
      await publishCloudLibrary({
        cloud: client,
        documentId: publisher.documentId,
        versionId: version.id,
        bytes: encodeLibraryRevisionFile(revision),
        library: {
          libraryId: manifest.libraryId,
          revisionId: manifest.revisionId,
          previousRevisionId: manifest.previousRevisionId,
          name: manifest.name.slice(0, DOCUMENT_VERSION_NAME_MAX_LENGTH),
          assetCount: manifest.assets.length
        },
        objectFetch
      })
    } catch (error) {
      if (error instanceof CloudAPIError && error.code === 'revision_conflict')
        throw new LibraryRevisionConflictError()
      if (error instanceof CloudAPIError && error.code === 'library_taken')
        throw new CloudLibraryTakenError(input.libraryId)
      throw error
    }
    return revision
  }
}
