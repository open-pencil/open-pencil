import { watch } from 'vue'

import { isAbortError } from '@open-pencil/std/errors'
import { searchFold } from '@open-pencil/std/strings'
import { useDocumentWorkspace } from '@open-pencil/vue/document/workspace'

import {
  createStorageAdapter,
  sameStorageLocation,
  StorageDocumentNotFoundError,
  storageLocationOf,
  type StorageDocument
} from '@/app/integrations/storage'
import { openFileFromPath } from '@/app/shell/menu/use'
import { activeStorageLocation, createStorageWorkspaceSource } from '@/app/storage/workspace/source'
import { openStorageDocumentInNewTab } from '@/app/tabs'

import {
  forgetMissingRecentFiles,
  forgetRecentDocument,
  recentFiles,
  type RecentDocument
} from './store'
import { loadRecentFileThumbnail } from './thumbnails'

/** The recent files with their previews, as Home and a New tab list them. */
export function useRecentFilesWorkspace() {
  const workspace = useDocumentWorkspace<RecentDocument>({
    source: {
      async refresh() {
        await forgetMissingRecentFiles()
        return recentFiles.value
      },
      loadPreview(documentId) {
        const document = recentFiles.value.find((candidate) => candidate.id === documentId)
        if (!document) return Promise.resolve(null)
        if (document.kind === 'local') return loadRecentFileThumbnail(document.path)
        return createStorageWorkspaceSource(
          () => undefined,
          () => storageLocationOf(document)
        ).loadPreview(document.documentId)
      }
    },
    refreshOnReconnect: false,
    previewConcurrency: 2,
    // A card without a preview says nothing of why, so the reason goes to the console.
    onPreviewError: (documentId, error) =>
      console.warn(`[Recent files] No preview for ${documentId}:`, error)
  })
  watch(recentFiles, () => void workspace.invalidate())
  return workspace
}

export type RecentFilesWorkspace = ReturnType<typeof useRecentFilesWorkspace>

/** The recent files whose name, path, or stored id holds `query`, already folded with `searchFold`. */
export function matchingRecentFiles(
  documents: readonly RecentDocument[],
  query: string
): readonly RecentDocument[] {
  if (!query) return documents
  return documents.filter((document) =>
    searchFold(
      `${document.name}\n${document.kind === 'local' ? document.path : document.documentId}`
    ).includes(query)
  )
}

function isGone(document: RecentDocument, error: unknown): boolean {
  if (isAbortError(error)) return false
  return document.kind === 'local' || error instanceof StorageDocumentNotFoundError
}

/**
 * Opens a recent file. A stored one opens with the revision its storage lists, so a stale copy on
 * this device is not taken for current: `listed` is the active storage's listing when the caller
 * has it, and other places are listed here; offline, the copy opens as it is. A local file that
 * cannot open is forgotten, and its error thrown; a stored one only when its storage holds it no
 * more, so one that failed offline, signed out, or during an outage can be tried again. One whose
 * open is cancelled, as by closing its tab, is kept.
 */
export async function openRecentDocument(
  document: RecentDocument,
  listed?: readonly StorageDocument[]
): Promise<void> {
  try {
    if (document.kind === 'local') {
      await openFileFromPath(document.path, { askAgain: true })
      return
    }
    const location = storageLocationOf(document)
    const listing =
      listed && sameStorageLocation(location, activeStorageLocation())
        ? listed
        : await createStorageAdapter(location)
            .listDocuments()
            .catch(() => [])
    const found = listing.find((candidate) => candidate.id === document.documentId)
    await openStorageDocumentInNewTab(
      found ?? { id: document.documentId, name: document.name, updatedAt: document.updatedAt },
      location
    )
  } catch (error) {
    if (isGone(document, error)) forgetRecentDocument(document.id)
    throw error
  }
}
