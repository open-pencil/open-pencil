import { shallowRef } from 'vue'

import type { EditorStore } from '@/app/editor/session'
import { rememberRecentStorageDocument } from '@/app/recent-files'
import { getLocalCanvasStore } from '@/app/storage/local-store'
import {
  keepBothVersions,
  kickSyncEngine,
  replaceStoredVersion,
  takeStoredVersion,
  type StorageConflict
} from '@/app/storage/sync'
import { reloadStorageDocumentInTab } from '@/app/tabs'

import { cloudRoomPermissions } from '../rooms/live'

export type CloudConflictChoice = 'keep-both' | 'use-cloud' | 'use-mine'

/** The tab whose conflict choice opens once its status shows, as a notification's click asks. */
export const conflictChoiceRequested = shallowRef<EditorStore | null>(null)

/** Opens the choice for `store`'s conflict, once its tab shows the document's status. */
export function requestConflictChoice(store: EditorStore): void {
  conflictChoiceRequested.value = store
}

/** The local preview of the save `conflict` is for: the copy's, while the copy holds that save. */
export async function readConflictPreview(
  documentId: string,
  conflict: StorageConflict
): Promise<Uint8Array | null> {
  const store = getLocalCanvasStore()
  const holdsIt = async () => (await store.getMeta(documentId))?.revision === conflict.revision
  if (!(await holdsIt())) return null
  const thumb = await store.readThumb(documentId).catch(() => null)
  // A save between these reads would show its preview for the one the choice is for.
  return (await holdsIt()) ? thumb : null
}

/**
 * Resolves the open document's `conflict`, the one the choice was offered for; a conflict that
 * changed meanwhile refuses with `StorageConflictChangedError`. Keeping both moves the tab to the
 * copy when the copy is its own last save, which the tab already shows; taking the server's
 * version reloads the tab with it, unless the tab is in a live room, whose document the room
 * holds; replacing it uploads the conflicting version over the newer one.
 */
export async function resolveCloudConflict(
  store: EditorStore,
  choice: CloudConflictChoice,
  copyName: string,
  conflict: StorageConflict
): Promise<void> {
  const binding = store.getStorageBinding()
  if (!binding) return
  if (choice === 'keep-both') {
    const copy = await keepBothVersions(binding.documentId, copyName, conflict)
    // The tab moves to the copy when the copy holds its own last save, so its edits since go on
    // there. A save another window made stays that window's: this tab, a document moved to
    // meanwhile, or one of its own saves still waiting, made before or while the copy was
    // made, stay as they are. So does a tab showing no save of this device, such as the stored
    // version it took while another window's save waited.
    const own = store.getStorageSaveBase()?.localRevision === copy.savedRevision
    if (own && store.getStorageBinding() === binding) {
      const copyBinding = { ...binding, documentId: copy.id }
      store.setStorageDocumentSource(copyBinding, copyName, copy.base)
      rememberRecentStorageDocument(copyBinding, copyName, store.state.documentKind)
    }
  } else if (choice === 'use-cloud') {
    const taken = await takeStoredVersion(binding.documentId, conflict)
    // A room tab shows the room's document, which its saver stores: the save discarded was not it.
    if (!cloudRoomPermissions.value.has(store)) {
      await reloadStorageDocumentInTab(store, taken, binding)
    }
  } else {
    await replaceStoredVersion(binding.documentId, conflict)
  }
  await kickSyncEngine()
}
