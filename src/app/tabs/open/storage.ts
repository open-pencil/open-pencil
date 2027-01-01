import { errorMessage } from '@open-pencil/std/errors'

import { describeDiagnosticError, recordStorageFailure } from '@/app/diagnostics'
import { viewDiagnosticsAction } from '@/app/diagnostics/view'
import { readFigDocument } from '@/app/document/io/fig'
import type { EditorPreparationHandle } from '@/app/editor/preparation/types'
import type { EditorStore } from '@/app/editor/session'
import { notificationMessages } from '@/app/i18n/notifications'
import { openFailureMessage } from '@/app/i18n/notifications/open-failure'
import {
  activeStorageProviderID,
  createStorageAdapter,
  sameStorageDocument,
  storageLocationOf,
  type StorageDocument,
  type StorageDocumentBinding,
  type StorageDocumentContent,
  type StorageLocation
} from '@/app/integrations/storage'
import { rememberRecentStorageDocument } from '@/app/recent-files'
import { toast } from '@/app/shell/ui'
import {
  getLocalCanvasStore,
  type LocalCanvasMeta,
  type LocalCanvasStore
} from '@/app/storage/local-store'
import { seedStorageCanvasFromRemote } from '@/app/storage/sync/persist'
import type { StorageContentWithBase } from '@/app/storage/sync/types'
import { figFile } from '@/app/tabs/open/fig'
import {
  failPreparation,
  releaseOpeningTab,
  reusableTabStore,
  showImportedGraph
} from '@/app/tabs/open/show'
import { emptyDocumentGraph, getTabsSnapshot, switchTab, type Tab } from '@/app/tabs/state'

/**
 * Whether this device's copy can open in place of downloading: it has unsent changes or a
 * conflict to resolve, or it is based on the revision the provider lists. Providers without
 * revisions fall back to comparing modification times.
 */
export function localCopyIsCurrent(local: LocalCanvasMeta, document: StorageDocument): boolean {
  if (local.syncStatus !== 'synced') return true
  if (document.revision != null) return local.remoteRevision === document.revision
  return !document.metadataAuthoritative || local.updatedAt >= document.updatedAt
}

/**
 * This device's copy of a document, its row and file read apart and again while a save lands
 * between them, so the row describes the bytes.
 */
async function readLocalCopy(local: LocalCanvasStore, id: string, signal: AbortSignal) {
  let localMetadata = await local.getMeta(id)
  let localBytes: Uint8Array | null
  let readAt: number | undefined
  do {
    signal.throwIfAborted()
    readAt = localMetadata?.revision
    localBytes = localMetadata?.hasFig ? await local.readFig(id) : null
    signal.throwIfAborted()
    localMetadata = await local.getMeta(id)
  } while (localMetadata?.revision !== readAt)
  return { localMetadata, localBytes }
}

/** How many times an open keeps a download over a copy that other windows keep changing. */
const OPEN_PASSES = 5

/**
 * A stored document's bytes: this device's copy when current, otherwise downloaded and kept. Its
 * base is what the bytes are: the copy's revision, on the provider revision the copy builds on,
 * even when another window's saves in it have not reached the provider yet.
 */
export async function readStorageDocument(
  binding: StorageDocumentBinding,
  document: StorageDocument,
  load: EditorPreparationHandle
): Promise<StorageContentWithBase> {
  load.update({ phase: 'reading', detail: document.name })
  const local = getLocalCanvasStore()
  let content: StorageDocumentContent | null = null
  // The download is kept only over the copy as it was read: a copy written meanwhile, as by a save
  // or an upload in another window, is at least as new as the download, and is shown instead.
  // One whose file was evicted since cannot be shown, and the download is then older than it, so
  // the document is downloaded again. Each pass needs another window to write the copy between
  // reading it and keeping the download; past a few, the open gives up rather than race on.
  let overtaken = false
  for (let pass = 0; ; pass++) {
    if (pass >= OPEN_PASSES) throw new Error('The document kept changing while it opened')
    const { localMetadata, localBytes } = await readLocalCopy(local, document.id, load.signal)
    if (overtaken && !localBytes) content = null
    const current = localMetadata && (overtaken || localCopyIsCurrent(localMetadata, document))
    if (localBytes && localMetadata && current) {
      return {
        bytes: localBytes,
        base: {
          localRevision: localMetadata.revision,
          remoteRevision: localMetadata.remoteRevision ?? null
        }
      }
    }
    content ??= await createStorageAdapter(binding).getDocument(
      document.id,
      (progress) =>
        load.update({
          phase: 'reading',
          detail: document.name,
          completed: progress.transferredBytes,
          total: progress.totalBytes,
          unit: 'bytes'
        }),
      load.signal
    )
    const localRevision = await seedStorageCanvasFromRemote({
      ...storageLocationOf(binding),
      canvasId: document.id,
      name: document.name,
      updatedAt: document.updatedAt,
      figBytes: content.bytes,
      remoteRevision: content.revision,
      ifRevision: localMetadata?.revision ?? null
    })
    load.signal.throwIfAborted()
    if (localRevision !== null) {
      return { bytes: content.bytes, base: { localRevision, remoteRevision: content.revision } }
    }
    overtaken = true
  }
}

function findStorageTab(target: StorageDocumentBinding): Tab | undefined {
  return getTabsSnapshot().find((tab) => {
    const binding = tab.store.getStorageBinding()
    return binding !== null && sameStorageDocument(binding, target)
  })
}

async function showStorageDocument(
  store: EditorStore,
  binding: StorageDocumentBinding,
  document: StorageDocument,
  load: EditorPreparationHandle,
  given?: StorageContentWithBase,
  beforeReplace?: () => void
): Promise<void> {
  // A document an app created through the API holds nothing yet: it opens empty, as a document
  // made here starts, and its first save gives it its first revision.
  // A copy this device still holds, such as one whose first upload failed, comes before that.
  const local = getLocalCanvasStore()
  if (!given && document.revision === null && !(await local.getMeta(document.id))?.hasFig) {
    await showImportedGraph(
      store,
      emptyDocumentGraph(document.kind ?? 'design'),
      // Made from nothing: a save another window made of it meanwhile is not this one's parent.
      () =>
        store.setStorageDocumentSource(binding, document.name, {
          localRevision: null,
          remoteRevision: null
        }),
      load
    )
    return
  }
  const { bytes, base } = given ?? (await readStorageDocument(binding, document, load))
  const file = figFile(bytes, document.name)
  load.update({ phase: 'decoding', detail: document.name })
  const imported = await readFigDocument(file, load.signal)
  try {
    beforeReplace?.()
  } catch (error) {
    // Never shown: its reader worker and archive go now, as a graph the tab replaces releases them.
    store.releaseGraphResources(imported)
    throw error
  }
  await showImportedGraph(
    store,
    imported,
    () => store.setStorageDocumentSource(binding, document.name, base),
    load,
    beforeReplace
  )
}

/** A tab that moved to another document while what it reloads was read and decoded. */
class TabMovedError extends Error {
  constructor() {
    super('The tab moved to another document')
    this.name = 'TabMovedError'
  }
}

/**
 * Shows what this device now holds for a tab's stored document, or `content` just taken from its
 * storage, which the tab's saves then build on. Content read for `binding` shows only while the
 * tab is still bound to it: one moved to another document meanwhile stays as it is.
 */
export async function reloadStorageDocumentInTab(
  store: EditorStore,
  content?: StorageContentWithBase,
  binding: StorageDocumentBinding | null = store.getStorageBinding()
): Promise<void> {
  if (!binding || store.getStorageBinding() !== binding) return
  const name = store.state.documentName
  const load = store.preparationController.begin({ kind: 'storage-open', subject: name })
  // Checked again once the content is decoded, before the tab's graph is replaced.
  const stillBound = () => {
    if (store.getStorageBinding() !== binding) throw new TabMovedError()
  }
  try {
    await showStorageDocument(
      store,
      binding,
      { id: binding.documentId, name, updatedAt: new Date().toISOString() },
      load,
      content,
      stillBound
    )
    load.complete()
  } catch (error) {
    // Nothing failed: the tab keeps the document it moved to.
    if (error instanceof TabMovedError) {
      load.cancel('superseded')
      return
    }
    failPreparation(load, 'read-failed', error)
    throw error
  }
}

export async function openStorageDocumentInNewTab(
  document: StorageDocument,
  location: StorageLocation = { providerId: activeStorageProviderID.value }
): Promise<EditorStore> {
  const binding: StorageDocumentBinding = {
    ...storageLocationOf(location),
    documentId: document.id
  }
  const existing = findStorageTab(binding)
  if (existing) {
    switchTab(existing.id)
    rememberRecentStorageDocument(binding, document.name, existing.store.state.documentKind)
    return existing.store
  }

  const opening = reusableTabStore()
  const { store } = opening
  store.state.documentName = document.name
  const load = store.preparationController.begin({
    kind: 'storage-open',
    subject: document.name
  })
  let succeeded = false
  try {
    await showStorageDocument(store, binding, document, load)
    rememberRecentStorageDocument(binding, document.name, store.state.documentKind)
    succeeded = true
  } catch (error) {
    if (!load.signal.aborted) {
      const diagnostic = describeDiagnosticError(error)
      load.fail({
        code: 'read-failed',
        message: errorMessage(error),
        retryable: diagnostic.retryable ?? true
      })
      recordStorageFailure({ operation: 'download', ...diagnostic })
      toast.error(
        notificationMessages.get().openFileFailed({
          name: document.name,
          error: openFailureMessage(error)
        }),
        viewDiagnosticsAction()
      )
    }
    await releaseOpeningTab(opening)
    throw error
  } finally {
    if (succeeded) load.complete()
  }
  return store
}
