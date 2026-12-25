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
import { isRoomOwnConflict } from '../rooms/saver'

export type CloudConflictChoice = 'keep-both' | 'use-cloud' | 'use-mine'

/** The tab whose conflict choice opens once its status shows, as a notification's click asks. */
export const conflictChoiceRequested = shallowRef<EditorStore | null>(null)

/** Opens the choice for `store`'s conflict, once its tab shows the document's status. */
export function requestConflictChoice(store: EditorStore): void {
  conflictChoiceRequested.value = store
}

/**
 * Taking the stored version would discard the room's own save, whose edits the room holds and the
 * server does not; the room's saver replaces with it instead.
 */
export class CloudRoomSaveError extends Error {
  constructor() {
    super('The room’s own save is not discarded for the stored version')
    this.name = 'CloudRoomSaveError'
  }
}

/** The choices a tab is offered for `conflict`: not the stored version over its room's own save. */
export function conflictChoices(
  store: EditorStore,
  conflict: StorageConflict
): readonly CloudConflictChoice[] {
  const binding = store.getStorageBinding()
  const roomOwn =
    binding !== null &&
    cloudRoomPermissions.value.has(store) &&
    isRoomOwnConflict(binding.documentId, conflict)
  return roomOwn ? ['keep-both', 'use-mine'] : ['keep-both', 'use-cloud', 'use-mine']
}

/**
 * The local preview of the save `conflict` is for: the cover its provider drew for that revision,
 * which the copy keeps while it holds that save, and which goes aside with the save once another
 * window's takes the copy. The copy's thumbnail is the document's, which a preview fetched from
 * the server replaces; a save without a cover shows none.
 */
export async function readConflictPreview(
  documentId: string,
  conflict: StorageConflict
): Promise<Uint8Array | null> {
  const store = getLocalCanvasStore()
  const own = await store.readRevisionExtras(documentId, conflict.revision).catch(() => null)
  if (own?.cover) return own.cover
  const kept = await store.readKeptSave(documentId, conflict.revision).catch(() => null)
  return kept?.cover ?? null
}

/**
 * Resolves the open document's `conflict`, the one the choice was offered for; a conflict that
 * changed meanwhile refuses with `StorageConflictChangedError`. Keeping both moves the tab to the
 * copy when the copy is its own last save, which the tab already shows; taking the server's
 * version reloads the tab with it, unless the tab is in a live room, whose document the room
 * holds, and refuses over the room's own save; replacing it uploads the conflicting version over
 * the newer one.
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
    if (!conflictChoices(store, conflict).includes('use-cloud')) throw new CloudRoomSaveError()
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
