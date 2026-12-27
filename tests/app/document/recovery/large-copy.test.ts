import { afterEach, expect, spyOn, test } from 'bun:test'

import 'fake-indexeddb/auto'
import { IDBFactory } from 'fake-indexeddb'
import { openDB } from 'idb'

import { getRecoveryStore, resetRecoveryStoreForTests } from '@/app/document/recovery'
import { createIdbRecoveryStore } from '@/app/document/recovery/idb'
import { APP_DATABASE_NAMES, readStoredBinary } from '@/app/storage/idb'
import {
  closeTab,
  createTab,
  getActiveStore,
  getActiveTabId,
  restoreRecoverySnapshot
} from '@/app/tabs'

import { settle, useAutomationHandlerGlobals } from '#tests/helpers/automation/handlers'
import { copiedBytes } from '#tests/helpers/recovery/controller'

const sharedFactory = globalThis.indexedDB
const refusals: Array<{ mockRestore: () => void }> = []
const openedTabs: string[] = []

afterEach(async () => {
  for (const id of openedTabs.splice(0)) {
    await closeTab(id, 'discard')
  }
  for (const refusal of refusals.splice(0)) {
    refusal.mockRestore()
  }
  resetRecoveryStoreForTests()
  globalThis.indexedDB = sharedFactory
})

useAutomationHandlerGlobals()

/** Chromium hands over neither a stream nor a file of 2 GiB as one buffer. */
function refuseWholeFiles() {
  const slices = new WeakSet<Blob>()
  const slice = Blob.prototype.slice
  const arrayBuffer = Blob.prototype.arrayBuffer
  refusals.push(
    spyOn(Response.prototype, 'arrayBuffer').mockRejectedValue(new TypeError('Failed to fetch')),
    spyOn(Blob.prototype, 'slice').mockImplementation(function (this: Blob, ...range) {
      const part = slice.apply(this, range)
      slices.add(part)
      return part
    }),
    spyOn(Blob.prototype, 'arrayBuffer').mockImplementation(function (this: Blob) {
      return slices.has(this)
        ? arrayBuffer.call(this)
        : Promise.reject(new DOMException('The file could not be read', 'NotReadableError'))
    })
  )
}

test('a document too large for one buffer keeps a copy of its edits, which opens again', async () => {
  globalThis.indexedDB = new IDBFactory()
  resetRecoveryStoreForTests()
  const { id, store } = createTab()
  openedTabs.push(id)
  refuseWholeFiles()
  store.graph.createNode('RECTANGLE', store.state.currentPageId, { name: 'Unsaved' })
  store.markDocumentChanged()

  await store.persistRecoveryNow()
  const [copy] = await getRecoveryStore().list()
  const restored = await settle(restoreRecoverySnapshot(copy.id))
  openedTabs.push(getActiveTabId())

  expect(getActiveStore()).toBe(restored)
  expect(restored.graph.getChildren(restored.state.currentPageId).map(({ name }) => name)).toEqual([
    'Unsaved'
  ])
})

test('v0.19, which reads a copy whole, gets past one it cannot read', async () => {
  globalThis.indexedDB = new IDBFactory()
  const store = createIdbRecoveryStore()
  const figBytes = new Blob([new Uint8Array([1, 2, 3])])
  refusals.push(spyOn(figBytes, 'size', 'get').mockReturnValue(3 * 1024 ** 3))
  await store.write({ id: 'large', sessionId: 'one', documentName: 'Large', figBytes })
  const database = await openDB(APP_DATABASE_NAMES.recovery)
  const row = await database.get('fig', 'large')
  database.close()

  expect(await copiedBytes(store, 'large')).toEqual(new Uint8Array([1, 2, 3]))
  refuseWholeFiles()
  // v0.19 reads the row with this same function.
  await expect(readStoredBinary(row)).resolves.toBeDefined()
})
