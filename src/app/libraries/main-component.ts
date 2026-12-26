import { isEqual } from 'es-toolkit'
import { toRaw, watch } from 'vue'

import type { LibraryLocation, SceneNode } from '@open-pencil/scene-graph'
import { errorMessage } from '@open-pencil/std/errors'

import { useActiveEditorStoreRef } from '@/app/editor/active-store'
import type { EditorStore } from '@/app/editor/session'
import { notificationMessages } from '@/app/i18n/notifications'
import { storageLocationOf } from '@/app/integrations/storage/location'
import { createStorageAdapter } from '@/app/integrations/storage/runtime'
import type {
  StorageAdapter,
  StorageDocument,
  StorageDocumentBinding
} from '@/app/integrations/storage/types'
import { openLibraryBrowser } from '@/app/libraries/browser/request'
import type { CloudLocation } from '@/app/libraries/places'
import { documentBucket, inBucket } from '@/app/libraries/places/bucket'
import { keptFileFor, libraryFilePath, type FileLocation } from '@/app/libraries/places/files'
import { useLibraryService } from '@/app/libraries/service'
import { openFileFromPath } from '@/app/shell/menu/files'
import { toast } from '@/app/shell/ui'
import { openFileInNewTab } from '@/app/tabs/open/file'
import { openStorageDocumentInNewTab } from '@/app/tabs/open/storage'
import { getTabsSnapshot } from '@/app/tabs/state'
import { isTauri } from '@/app/tauri/env'

/**
 * Opens `documentId`, kept where `binding`, `editor`'s document's place when the request began,
 * says, in a bucket or a Cloud workspace: at the place's current metadata, so a copy this device
 * synced earlier opens only while it is current; offline, or with none, the copy this device
 * keeps opens. The place stays the one the request began in, though the document is saved
 * elsewhere meanwhile.
 */
async function openKeptDocument(
  editor: EditorStore,
  binding: StorageDocumentBinding,
  adapter: StorageAdapter,
  documentId: string,
  libraryId: string
): Promise<EditorStore | null> {
  const current = await adapter.getDocumentMetadata?.(documentId).catch(() => null)
  const name = editor.graph.enabledLibraries.get(libraryId)?.name ?? libraryId
  const document: StorageDocument = current
    ? { id: documentId, ...current, metadataAuthoritative: true }
    : { id: documentId, name, updatedAt: '' }
  return openStorageDocumentInNewTab(document, storageLocationOf(binding))
}

/** Opens the library file `location` names: on the desktop by its path, in a browser as given. */
async function openLibraryFile(
  editor: EditorStore,
  libraryId: string,
  location: FileLocation
): Promise<EditorStore | null> {
  if (isTauri()) {
    const path = libraryFilePath(editor, location)
    // A file the app was not given yet is asked for in the Open dialog, starting at it.
    return path ? ((await openFileFromPath(path, { askAgain: true })) ?? null) : null
  }
  const kept = await keptFileFor(libraryId, location)
  if (!kept) return null
  if ((await kept.handle.queryPermission?.({ mode: 'read' })) === 'prompt') {
    await kept.handle.requestPermission?.({ mode: 'read' })
  }
  return openFileInNewTab(await kept.handle.getFile(), { handle: kept.handle })
}

/**
 * Opens the document of `editor`'s Cloud workspace that `libraryId` is published from, which the
 * workspace lists; only the workspace the document is in.
 */
async function openWorkspaceLibrary(
  editor: EditorStore,
  libraryId: string,
  location: CloudLocation
): Promise<EditorStore | null> {
  const workspace = useLibraryService().places.workspaceOf(editor)
  const binding = editor.getStorageBinding()
  if (!binding || !workspace?.documentOf || !isEqual(workspace.location, location)) return null
  const documentId = await workspace.documentOf(libraryId).catch(() => null)
  if (!documentId) return null
  const adapter = createStorageAdapter(storageLocationOf(binding))
  return openKeptDocument(editor, binding, adapter, documentId, libraryId)
}

/**
 * Opens the document a library lives in, where `editor`'s document says it is: a library file, a
 * document in its bucket, or one in its Cloud workspace; null for a library with no document to
 * open here, as the community gallery's.
 */
async function openLibraryDocument(
  editor: EditorStore,
  libraryId: string,
  location: LibraryLocation | undefined
): Promise<EditorStore | null> {
  if (location?.kind === 'file') return openLibraryFile(editor, libraryId, location)
  if (location?.kind === 'cloud') return openWorkspaceLibrary(editor, libraryId, location)
  if (location?.kind !== 'bucket') return null
  // Only the bucket the document is kept in: one it was moved away from is not reachable.
  const bucket = documentBucket(editor)
  const binding = editor.getStorageBinding()
  if (!bucket || !binding || !inBucket(bucket, location)) return null
  return openKeptDocument(editor, binding, bucket.adapter, location.documentId, libraryId)
}

/**
 * The community library the selected instance's main component comes from; null for any other
 * instance. Such a library has no file to open, so the instance offers to view the library, as
 * Figma offers to view a UI kit in its Community.
 */
export function instanceCommunityLibrary(editor: EditorStore, instanceId: string): string | null {
  const libraryId = editor.graph.getMainComponent(instanceId)?.librarySource?.identity.libraryId
  if (!libraryId) return null
  const location = editor.graph.enabledLibraries.get(libraryId)?.location
  return location?.kind === 'community' ? libraryId : null
}

/** The component in the library's document that `copy` is a copy of, loading pages to find it. */
async function findOriginal(library: EditorStore, copy: SceneNode): Promise<SceneNode | null> {
  const layerId = copy.libraryLayerId
  if (!layerId) return null
  const find = () =>
    [...library.graph.getAllNodes()].find(
      (node) =>
        (node.type === 'COMPONENT' || node.type === 'COMPONENT_SET') &&
        (node.source.id ?? node.id) === layerId
    ) ?? null
  const loaded = find()
  if (loaded) return loaded
  for (const page of library.graph.getPages()) {
    await library.loadPageNodes(page.id)
    const found = find()
    if (found) return found
  }
  return null
}

/**
 * Goes to the library's own file at the component an instance's main component copies, where the
 * person edits it, as Figma opens a library file; where there is no file to open, as for the
 * community gallery, the component browser shows the library.
 */
export async function openLibraryMainComponent(
  editor: EditorStore,
  componentId: string
): Promise<void> {
  const copy = editor.graph.getNode(componentId)
  const source = copy?.librarySource
  if (!copy || !source) return
  const { libraryId } = source.identity
  const location = editor.graph.enabledLibraries.get(libraryId)?.location
  const library = await openLibraryDocument(editor, libraryId, location)
  if (!library) {
    openLibraryBrowser({ libraryId })
    return
  }
  const original = await findOriginal(library, copy)
  if (original) await library.focusComponent(original.id)
}

/**
 * Has every document's Go to main component open a library's own file: each document is watched
 * once it is first shown, whether opened from a file or created empty, and let go once its tab
 * closes, so a closed document is not kept alive by its listener. Returns what stops it.
 */
export function watchLibraryMainComponents(): () => void {
  const listening = new Map<EditorStore, () => void>()
  const shown = useActiveEditorStoreRef()
  const stopShown = watch(
    () => shown.value,
    (shown) => {
      const editor = shown && toRaw(shown)
      if (!editor || listening.has(editor)) return
      listening.set(
        editor,
        editor.onEditorEvent('component:library-main-requested', (componentId) => {
          // A library file gone since it was given, for one, is said, not a click doing nothing.
          openLibraryMainComponent(editor, componentId).catch((cause: unknown) => {
            toast.error(notificationMessages.get().operationFailed({ error: errorMessage(cause) }))
          })
        })
      )
    },
    { immediate: true }
  )
  // A document stays heard while its tab is open or it is shown, as a version preview is apart
  // from any tab; once neither, its listener goes, so it does not keep the document alive.
  const stopClosed = watch(
    () => [...getTabsSnapshot().map((tab) => toRaw(tab.store)), shown.value && toRaw(shown.value)],
    (open) => {
      for (const [editor, unsubscribe] of listening) {
        if (open.includes(editor)) continue
        unsubscribe()
        listening.delete(editor)
      }
    }
  )
  // Stopped, it hears no document's requests, and a watch started again hears each anew.
  return () => {
    stopShown()
    stopClosed()
    for (const unsubscribe of listening.values()) unsubscribe()
    listening.clear()
  }
}
