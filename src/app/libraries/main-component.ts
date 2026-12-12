import { watch } from 'vue'

import type { LibraryLocation, SceneNode } from '@open-pencil/scene-graph'

import { useActiveEditorStoreRef } from '@/app/editor/active-store'
import type { EditorStore } from '@/app/editor/session'
import { storageLocationOf } from '@/app/integrations/storage/location'
import type { StorageDocument } from '@/app/integrations/storage/types'
import { openLibraryBrowser } from '@/app/libraries/browser/request'
import { documentBucket, inBucket } from '@/app/libraries/places/bucket'
import { libraryFilePath } from '@/app/libraries/places/files'
import { keptLibraryFile } from '@/app/libraries/places/handles'
import { openFileFromPath } from '@/app/shell/menu/files'
import { openFileInNewTab } from '@/app/tabs/open/file'
import { openStorageDocumentInNewTab } from '@/app/tabs/open/storage'
import { isTauri } from '@/app/tauri/env'

/**
 * Opens the document a library lives in, where `editor`'s document says it is: a library file,
 * or a document in its bucket; null for a library with no document to open here, as the
 * community gallery's.
 */
async function openLibraryDocument(
  editor: EditorStore,
  libraryId: string,
  location: LibraryLocation | undefined
): Promise<EditorStore | null> {
  if (location?.kind === 'file') {
    if (isTauri()) {
      const path = libraryFilePath(editor, location)
      // A file the app was not given yet is asked for in the Open dialog, starting at it.
      return path ? ((await openFileFromPath(path, { askAgain: true })) ?? null) : null
    }
    const kept = await keptLibraryFile(libraryId)
    if (!kept) return null
    if ((await kept.handle.queryPermission?.({ mode: 'read' })) === 'prompt') {
      await kept.handle.requestPermission?.({ mode: 'read' })
    }
    return openFileInNewTab(await kept.handle.getFile(), { handle: kept.handle })
  }
  if (location?.kind === 'bucket') {
    // Only the bucket the document is kept in: one it was moved away from is not reachable.
    const bucket = documentBucket(editor)
    const binding = editor.getStorageBinding()
    if (!bucket || !binding || !inBucket(bucket, location)) return null
    // The bucket's current metadata, so a copy this device synced earlier opens only while it is
    // current; offline, or with none, the copy this device keeps opens.
    const current = await bucket.adapter
      .getDocumentMetadata?.(location.documentId)
      .catch(() => null)
    const name = editor.graph.enabledLibraries.get(libraryId)?.name ?? libraryId
    const document: StorageDocument = current
      ? { id: location.documentId, ...current, metadataAuthoritative: true }
      : { id: location.documentId, name, updatedAt: '' }
    return openStorageDocumentInNewTab(document, storageLocationOf(binding))
  }
  return null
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

const watched = new WeakSet<EditorStore>()

/**
 * Has every document's Go to main component open a library's own file: each document is watched
 * once it is first shown, whether opened from a file or created empty. Returns what stops it.
 */
export function watchLibraryMainComponents(): () => void {
  return watch(
    useActiveEditorStoreRef(),
    (editor) => {
      if (!editor || watched.has(editor)) return
      watched.add(editor)
      editor.onEditorEvent('component:library-main-requested', (componentId) => {
        void openLibraryMainComponent(editor, componentId)
      })
    },
    { immediate: true }
  )
}
