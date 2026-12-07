import { createCloudAPIClient, type CloudFetch } from '@open-pencil/cloud/client'
import type { LibraryCatalog } from '@open-pencil/core/library'

import type { EditorStore } from '@/app/editor/session'
import { storageFetch } from '@/app/integrations/storage/s3/fetch'
import { CloudLibraryCatalog } from '@/app/libraries/catalog/cloud'
import { CommunityLibraryCatalog } from '@/app/libraries/catalog/community'
import type { RoutedLibraryCatalog } from '@/app/libraries/catalog/routed'
import { readLibraryCatalogSource } from '@/app/libraries/preferences'
import type { LibraryService } from '@/app/libraries/service'
import { OFFICIAL_CLOUD_URL } from '@/constants'

import { cloudFetch, discoverCloudServer } from './sessions/connection'
import { cloudShareTarget } from './sharing/document'
import { saveVersion } from './versions/actions'

/**
 * The libraries of the workspace the document is in, which it publishes to; none for a document
 * that is not on a signed-in Cloud server.
 */
export function workspaceLibraryCatalog(editor: EditorStore): LibraryCatalog | null {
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

/** Each document's own view of the libraries, kept while it stays in the same workspace. */
const documentViews = new WeakMap<EditorStore, { workspace: string | null; view: LibraryCatalog }>()

/**
 * The catalog `editor`'s own reads go to while Workspace is the chosen source: its workspace's,
 * whichever document the libraries panel follows meanwhile; the chosen source's otherwise. One
 * view serves the document's reads in turn, so a gallery library its listing found is read from
 * the gallery when it is inserted next.
 */
export function documentWorkspaceCatalog(
  editor: EditorStore,
  catalog: RoutedLibraryCatalog
): LibraryCatalog | null {
  if (readLibraryCatalogSource() !== 'cloud') return null
  const binding = editor.getStorageBinding()
  const workspace = (binding && cloudShareTarget(binding)?.workspaceId) ?? null
  const kept = documentViews.get(editor)
  if (kept?.workspace === workspace) return kept.view
  const view = catalog.forWorkspace(workspaceLibraryCatalog(editor))
  documentViews.set(editor, { workspace, view })
  return view
}

/**
 * Points the libraries at the document's workspace while Workspace is the chosen source, since
 * the service serves every tab; a document outside Cloud reads this browser's libraries instead,
 * and the choice stays for the next Cloud document.
 */
export function followWorkspaceLibraries(editor: EditorStore, service: LibraryService): void {
  if (readLibraryCatalogSource() !== 'cloud') return
  const catalog = workspaceLibraryCatalog(editor)
  if (catalog) service.useRemoteCatalog('cloud', catalog)
  else service.useLocalCatalog({ remember: false })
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
