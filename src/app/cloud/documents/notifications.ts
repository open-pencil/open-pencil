import { watch } from 'vue'

import type { CollaborationReadOnly } from '@open-pencil/cloud/contract'
import { messageStores } from '@open-pencil/vue/i18n'

import type { EditorStore } from '@/app/editor/session'
import { notify, type NotificationEvent } from '@/app/shell/notifications'
import { readStorageConflict } from '@/app/storage/sync'
import { onStorageWorkspaceEvent } from '@/app/storage/workspace/events'
import { getTabForStore, getTabsSnapshot, switchTab } from '@/app/tabs'

import { cloudRoomPermissions, cloudRoomsReadOnly } from '../rooms/live'
import { editorUpdateRoute } from '../sessions/update'
import { requestConflictChoice } from './conflict'
import { isCloudBinding } from './status'

/** Where a tab's room access leaves it: editing, viewing, or viewing for a reason it explains. */
type RoomAccess = 'edit' | 'view' | CollaborationReadOnly

/**
 * The reason a Cloud tab's edits stopped, if they did: it could edit, and now views because its
 * owner's storage is full or a newer build opened the document to edit. A tab that opened so was
 * never editing, so it says nothing.
 */
function lostEditing(
  before: RoomAccess | undefined,
  after: RoomAccess
): CollaborationReadOnly | null {
  return before === 'edit' && after !== 'edit' && after !== 'view' ? after : null
}

function notifyReadOnly(store: EditorStore, reason: CollaborationReadOnly): void {
  const tabId = getTabForStore(store)?.id
  if (!tabId) return
  const messages = messageStores['cloud/editor'].get()
  const notice = {
    'storage-limit': { event: 'cloudStorageFull', body: messages.statusStorageFullDetail },
    'editor-outdated': {
      event: 'cloudEditorOutdated',
      // A package whose store delivers updates is updated there, not from the app.
      body: editorUpdateRoute()
        ? messages.statusEditorOutdatedDetail
        : messages.statusEditorOutdatedStoreDetail
    }
  } as const satisfies Record<CollaborationReadOnly, { event: NotificationEvent; body: string }>
  notify({
    ...notice[reason],
    title: messages.viewOnlyTitle({ name: store.state.documentName }),
    tabId,
    tag: `${reason}:${tabId}`,
    open: () => void switchTab(tabId)
  })
}

function notifyConflict(store: EditorStore, documentId: string): void {
  const tabId = getTabForStore(store)?.id
  if (!tabId) return
  const messages = messageStores['cloud/editor'].get()
  notify({
    event: 'cloudConflict',
    title: messages.changedInTwoPlaces({ name: store.state.documentName }),
    body: messages.conflictDescription,
    tabId,
    tag: `conflict:${tabId}`,
    open: () => {
      if (!switchTab(tabId)) return
      // Keeping both moves the tab to the copy, which is not the document this was about.
      if (store.getStorageBinding()?.documentId === documentId) requestConflictChoice(store)
    }
  })
}

/**
 * The open Cloud tab of `documentId` whose conflict waits for the person. A tab in a live room is
 * not told: its saver settles the room's own conflicts as they come, and one of a save made
 * outside the room on this device shows in the tab's status until the person chooses.
 */
function tabWaitingOnConflict(documentId: string): EditorStore | null {
  const tab = getTabsSnapshot().find((candidate) => {
    const binding = candidate.store.getStorageBinding()
    return (
      candidate.kind === 'document' &&
      !cloudRoomPermissions.value.has(candidate.store) &&
      isCloudBinding(binding) &&
      binding?.documentId === documentId
    )
  })
  return tab?.store ?? null
}

/**
 * Notifies, while the person is away, when an open Cloud document needs them: it was changed in two
 * places and waits for a choice, or its owner's storage filled or a newer build opened it to edit,
 * so it can no longer be edited here. Each says so once, until the document leaves that state.
 * Returns what stops watching.
 */
export function watchCloudDocumentNotices(): () => void {
  const access = new WeakMap<EditorStore, RoomAccess>()
  const stopAccess = watch([cloudRoomPermissions, cloudRoomsReadOnly], ([permissions, reasons]) => {
    for (const [store, permission] of permissions) {
      const next = reasons.get(store) ?? permission
      const lost = lostEditing(access.get(store), next)
      if (lost) notifyReadOnly(store, lost)
      access.set(store, next)
    }
  })

  const conflicted = new Set<string>()
  // The latest check of each document: an earlier one that answers last has nothing to say.
  const checks = new Map<string, number>()
  let stopped = false
  async function checkConflict(documentId: string) {
    const check = (checks.get(documentId) ?? 0) + 1
    checks.set(documentId, check)
    const conflict = await readStorageConflict(documentId)
    if (stopped || checks.get(documentId) !== check) return
    if (!conflict) {
      conflicted.delete(documentId)
      return
    }
    const store = tabWaitingOnConflict(documentId)
    if (!store || conflicted.has(documentId)) return
    conflicted.add(documentId)
    notifyConflict(store, documentId)
  }
  const stopConflicts = onStorageWorkspaceEvent(({ documentId }) => {
    if (documentId) void checkConflict(documentId).catch(() => undefined)
  })

  return () => {
    stopped = true
    stopAccess()
    stopConflicts()
  }
}
