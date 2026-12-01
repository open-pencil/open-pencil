import type { LibraryCatalog } from '@open-pencil/core/library'

import type { EditorStore } from '@/app/editor/session'
import { storageFetch } from '@/app/integrations/storage/s3/fetch'
import { CloudLibraryCatalog } from '@/app/libraries/catalog/cloud'
import { readLibraryCatalogSource } from '@/app/libraries/preferences'
import type { LibraryService } from '@/app/libraries/service'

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
