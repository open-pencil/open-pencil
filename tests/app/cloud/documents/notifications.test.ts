import { afterEach, beforeEach, describe, expect, mock, spyOn, test, type Mock } from 'bun:test'

import { nextTick } from 'vue'

import { createDeferred } from '@open-pencil/std/async'
import { asDouble } from '@open-pencil/test-support/doubles'

import { conflictChoiceRequested } from '@/app/cloud/documents/conflict'
import { watchCloudDocumentNotices } from '@/app/cloud/documents/notifications'
import { cloudRoomPermissions, cloudRoomsReadOnly } from '@/app/cloud/rooms/live'
import { CLOUD_STORAGE_PROVIDER_ID } from '@/app/cloud/sessions/token'
import type { StorageDocumentBinding } from '@/app/integrations/storage/types'
import * as notifications from '@/app/shell/notifications'
import * as sync from '@/app/storage/sync'
import { emitStorageWorkspaceEvent } from '@/app/storage/workspace/events'
import { closeTab, createTab } from '@/app/tabs'

const DOCUMENT = '6f1d2c3b-4a5e-4f60-8b71-92a3b4c5d6e7'
const LOCATION = { providerId: CLOUD_STORAGE_PROVIDER_ID, profileId: 'server', containerId: 'w' }

let notify: Mock<typeof notifications.notify>
/** Whether the document's first queued save waits on a conflict, as the queue says. */
let status: 'conflict' | 'synced' = 'synced'
let stop: () => void = () => undefined
let openedIds: string[] = []

function openCloudTab() {
  const tab = createTab()
  const binding = spyOn(tab.store, 'getStorageBinding').mockReturnValue(
    asDouble<StorageDocumentBinding>({ ...LOCATION, documentId: DOCUMENT })
  )
  openedIds.push(tab.id)
  return { ...tab, binding }
}

/** The sync engine parks or uploads the document's save and says it changed, as after an upload. */
async function syncs(next: typeof status) {
  status = next
  emitStorageWorkspaceEvent({ ...LOCATION, documentId: DOCUMENT, kind: 'changed' })
  await Bun.sleep(0)
}

const shown = () => notify.mock.calls.map(([notice]) => [notice.event, notice.tabId])

beforeEach(() => {
  status = 'synced'
  notify = spyOn(notifications, 'notify').mockImplementation(() => undefined)
  spyOn(sync, 'readStorageConflict').mockImplementation(async () =>
    status === 'conflict' ? { revision: 1, conflictRevision: null } : null
  )
  stop = watchCloudDocumentNotices()
})

afterEach(async () => {
  stop()
  mock.restore()
  cloudRoomPermissions.value = new Map()
  cloudRoomsReadOnly.value = new Map()
  for (const id of openedIds) await closeTab(id, 'discard')
  openedIds = []
  conflictChoiceRequested.value = null
})

describe('Cloud document notifications', () => {
  test('tell once about a conflict in an open tab, and again after it was resolved', async () => {
    const { id } = openCloudTab()
    await syncs('conflict')
    await syncs('conflict')
    expect(shown()).toEqual([['cloudConflict', id]])

    await syncs('synced')
    await syncs('conflict')
    expect(shown()).toHaveLength(2)
  })

  test('go by the latest check of a document when an earlier one answers last', async () => {
    const { id } = openCloudTab()
    // A check that read a conflict answers only after a later one found it resolved.
    const answer = createDeferred<undefined>()
    const read = spyOn(sync, 'readStorageConflict')
    read.mockImplementationOnce(async () => {
      await answer.promise
      return { revision: 1, conflictRevision: null }
    })
    await syncs('conflict')
    await syncs('synced')
    answer.resolve(undefined)
    // The check goes on with that answer before this does.
    await read.mock.results[0]?.value
    expect(shown()).toEqual([])

    await syncs('conflict')
    expect(shown()).toEqual([['cloudConflict', id]])
  })

  test('open the version choice on a click, unless the tab moved to a copy meanwhile', async () => {
    const { binding } = openCloudTab()
    await syncs('conflict')
    const open = () => notify.mock.calls.at(-1)?.[0].open?.()
    open()
    expect(conflictChoiceRequested.value).not.toBeNull()

    conflictChoiceRequested.value = null
    // Keeping both versions moves the tab to the copy.
    binding.mockReturnValue(
      asDouble<StorageDocumentBinding>({ ...LOCATION, documentId: crypto.randomUUID() })
    )
    open()
    expect(conflictChoiceRequested.value).toBeNull()
  })

  test('tell the tab outside a room when another tab of the document is in one', async () => {
    const live = openCloudTab()
    const waiting = openCloudTab()
    cloudRoomPermissions.value = new Map([[live.store, 'edit']])
    await nextTick()
    await syncs('conflict')
    expect(shown()).toEqual([['cloudConflict', waiting.id]])
  })

  test('leave out a conflict the room settles, and one of a document no tab shows', async () => {
    await syncs('conflict')
    const { store } = openCloudTab()
    cloudRoomPermissions.value = new Map([[store, 'edit']])
    await nextTick()
    await syncs('synced')
    await syncs('conflict')
    expect(shown()).toEqual([])
  })

  test('tell when an editing tab becomes view only at the storage limit, not one opened so', async () => {
    const { id, store } = openCloudTab()
    cloudRoomPermissions.value = new Map([[store, 'view']])
    cloudRoomsReadOnly.value = new Map([[store, 'storage-limit']])
    await nextTick()
    expect(shown()).toEqual([])

    // Its owner frees space, the tab edits, and then their storage fills again.
    cloudRoomsReadOnly.value = new Map()
    cloudRoomPermissions.value = new Map([[store, 'edit']])
    await nextTick()
    // The room is joined again with its new access: the tab leaves it, then views.
    cloudRoomPermissions.value = new Map()
    await nextTick()
    cloudRoomPermissions.value = new Map([[store, 'view']])
    cloudRoomsReadOnly.value = new Map([[store, 'storage-limit']])
    await nextTick()
    expect(shown()).toEqual([['cloudStorageFull', id]])
  })

  test('tell when an editing tab becomes view only because a newer version edits it', async () => {
    const { id, store } = openCloudTab()
    cloudRoomPermissions.value = new Map([[store, 'edit']])
    await nextTick()
    // The relay closes the older editor, and it joins again with a view ticket that says why.
    cloudRoomPermissions.value = new Map()
    await nextTick()
    cloudRoomPermissions.value = new Map([[store, 'view']])
    cloudRoomsReadOnly.value = new Map([[store, 'editor-outdated']])
    await nextTick()
    expect(shown()).toEqual([['cloudEditorOutdated', id]])
  })
})
