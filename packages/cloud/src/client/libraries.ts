import type {
  CloudLibrary,
  CloudLibraryDownload,
  CreateLibraryUploadInput,
  PublishLibraryInput,
  PublishedLibrary
} from '#cloud/contract'
import { pickBy } from 'es-toolkit/object'

import type { CloudContractClient } from './contract'
import { cloudChecksum } from './files/checksum'
import { fetchVerified } from './files/download'
import { putCloudObject, type CloudObjectFetch } from './files/objects'

/** A workspace's libraries: listing them, downloading a revision, and publishing a document. */
export function createLibraryRequests(contract: CloudContractClient['libraries']) {
  return {
    /** The workspace's libraries, each at the version it was last published at. */
    async listWorkspaceLibraries(workspaceId: string): Promise<CloudLibrary[]> {
      return (await contract.list({ params: { workspaceId } })).libraries
    },
    /** Where to download a revision of a workspace's library, its newest by default. */
    async getWorkspaceLibrary(
      workspaceId: string,
      libraryId: string,
      revisionId?: string
    ): Promise<CloudLibraryDownload> {
      return contract.download({
        params: { workspaceId, libraryId },
        query: pickBy({ revisionId }, (value) => value !== undefined)
      })
    },
    async createLibraryUpload(documentId: string, input: CreateLibraryUploadInput) {
      return contract.createUpload({ params: { documentId }, body: input })
    },
    async publishLibrary(
      documentId: string,
      versionId: string,
      input: PublishLibraryInput
    ): Promise<CloudLibrary> {
      return (await contract.publish({ params: { documentId, versionId }, body: input })).library
    }
  }
}

type LibraryRequests = ReturnType<typeof createLibraryRequests>

/**
 * Publishes a version of a document as a library: the file the editor built of the library goes
 * to the object store, then the server records it on the version.
 */
export async function publishCloudLibrary(input: {
  cloud: Pick<LibraryRequests, 'createLibraryUpload' | 'publishLibrary'>
  documentId: string
  versionId: string
  bytes: Uint8Array
  library: PublishedLibrary
  objectFetch: CloudObjectFetch
  signal?: AbortSignal
}): Promise<CloudLibrary> {
  const checksum = await cloudChecksum(input.bytes)
  const offer = await input.cloud.createLibraryUpload(input.documentId, {
    byteSize: input.bytes.byteLength,
    checksum,
    contentType: 'application/json'
  })
  const multipart = await putCloudObject(offer.upload, {
    bytes: input.bytes,
    objectFetch: input.objectFetch,
    signal: input.signal
  })
  return input.cloud.publishLibrary(input.documentId, input.versionId, {
    uploadId: offer.id,
    checksum,
    ...(multipart ? { multipart } : {}),
    library: input.library
  })
}

/** A library revision's file, checked against the size and checksum the server recorded. */
export function downloadCloudLibrary(
  library: CloudLibraryDownload,
  objectFetch: CloudObjectFetch,
  signal?: AbortSignal
): Promise<Uint8Array> {
  return fetchVerified(library.download, library, objectFetch, signal)
}
