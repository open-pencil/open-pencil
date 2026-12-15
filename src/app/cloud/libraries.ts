import { createCloudAPIClient, type CloudFetch } from '@open-pencil/cloud/client'
import type { LibraryCatalog } from '@open-pencil/core/library'

import type { EditorStore } from '@/app/editor/session'
import { storageFetch } from '@/app/integrations/storage/s3/fetch'
import { CloudLibraryCatalog } from '@/app/libraries/catalog/cloud'
import { CommunityLibraryCatalog } from '@/app/libraries/catalog/community'
import type { WorkspaceLibraries } from '@/app/libraries/places'
import { OFFICIAL_CLOUD_URL } from '@/constants'

import { cloudFetch, discoverCloudServer } from './sessions/connection'
import { cloudShareTarget } from './sharing/document'
import { saveVersion } from './versions/actions'

/**
 * The libraries of the workspace the document is in, which it publishes to; none for a document
 * that is not on a signed-in Cloud server.
 */
export function workspaceLibraryCatalog(editor: EditorStore): CloudLibraryCatalog | null {
  const binding = editor.getStorageBinding()
  const target = binding && cloudShareTarget(binding)
  if (!target?.workspaceId) return null
  return new CloudLibraryCatalog({
    client: target.client,
    workspaceId: target.workspaceId,
    objectFetch: (input, init) => storageFetch(input, init),
    publisher: {
      documentId: target.documentId,
      nameVersion: (input) => saveVersion(editor, input)
    }
  })
}

/**
 * The libraries of the workspace the document is in, and where they are, which a document of the
 * workspace saves with the libraries it uses; none outside a signed-in Cloud workspace.
 */
export function workspaceLibraries(editor: EditorStore): WorkspaceLibraries | null {
  const binding = editor.getStorageBinding()
  const target = binding && cloudShareTarget(binding)
  const catalog = workspaceLibraryCatalog(editor)
  if (!target?.workspaceId || !catalog) return null
  return {
    catalog,
    location: { kind: 'cloud', origin: target.server.url, workspaceId: target.workspaceId },
    documentOf: (libraryId) => catalog.documentOf(libraryId)
  }
}

/**
 * Gallery requests carry no account, as the tour's do: the gallery answers any page, which a
 * request with credentials could not read.
 */
const communityFetch: CloudFetch = (input, init) =>
  cloudFetch(input, { ...init, credentials: 'omit' })

/**
 * The libraries the official Cloud server's community gallery publishes, as the tour comes from
 * it: read without an account, and in the desktop app without the webview's CORS. A server with
 * no gallery publishes none.
 */
export function communityLibraryCatalog(): LibraryCatalog {
  return new CommunityLibraryCatalog({
    async connect() {
      const discovery = await discoverCloudServer(OFFICIAL_CLOUD_URL)
      if (!discovery.community) return null
      const { apiURL } = discovery
      return { client: createCloudAPIClient(apiURL, { fetch: communityFetch }), apiURL }
    },
    objectFetch: (input, init) => communityFetch(input, init)
  })
}
