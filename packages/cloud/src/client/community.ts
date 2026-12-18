import type {
  CloudLibraryDownload,
  CommunityLibrary,
  CommunityDocuments,
  CommunityDownload
} from '#cloud/contract'
import { joinURL, withQuery } from 'ufo'

import type { CloudContractClient } from './contract'

/** The server’s community gallery, which anyone may open without signing in. */
export function createCommunityRequests(contract: CloudContractClient['community']) {
  return {
    /** The gallery's documents, most recently changed first. */
    async listCommunityDocuments(): Promise<CommunityDocuments> {
      return (await contract.list()).body
    },
    /**
     * A document of the server's community gallery as it is now, or one of its named versions,
     * which anyone may open without signing in.
     */
    getCommunityDocument(
      documentId: string,
      versionId: string | null = null
    ): Promise<CommunityDownload> {
      return contract.document({
        params: { documentId },
        query: versionId ? { version: versionId } : {}
      })
    },
    /** The libraries the gallery's documents publish, which any workspace may use read-only. */
    async listCommunityLibraries(): Promise<CommunityLibrary[]> {
      return (await contract.libraries()).body.libraries
    },
    /** A revision of a gallery library, its newest by default, and where its file is. */
    getCommunityLibrary(libraryId: string, revisionId?: string): Promise<CloudLibraryDownload> {
      return contract.library({ params: { libraryId }, query: revisionId ? { revisionId } : {} })
    }
  }
}

/**
 * A gallery library's file, read through the gallery's route for its documents' stored parts
 * rather than the storage link, which answers only the deployment's own pages: an editor on any
 * origin, or the desktop app, may use a gallery library.
 */
export function throughCommunityRoute(
  library: CloudLibraryDownload,
  apiURL: string
): CloudLibraryDownload {
  const { documentId, versionId } = library.library
  const route = joinURL(apiURL, 'community', documentId, 'objects')
  return {
    ...library,
    download: {
      ...library.download,
      url: withQuery(route, { checksum: library.checksum, version: versionId }),
      headers: {}
    }
  }
}
