import { afterEach, expect, spyOn, test } from 'bun:test'

import 'fake-indexeddb/auto'
import { IDBFactory } from 'fake-indexeddb'

import { getRecoveryStore, resetRecoveryStoreForTests } from '@/app/document/recovery'
import { createTab, getActiveStore, restoreRecoverySnapshot } from '@/app/tabs'

import { settle, useAutomationHandlerGlobals } from '#tests/helpers/automation/handlers'

useAutomationHandlerGlobals()

const sharedFactory = globalThis.indexedDB
const refusals: Array<{ mockRestore: () => void }> = []

afterEach(() => {
  for (const refusal of refusals.splice(0)) {
    refusal.mockRestore()
  }
  resetRecoveryStoreForTests()
  globalThis.indexedDB = sharedFactory
})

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
  const { store } = createTab()
  refuseWholeFiles()
  store.graph.createNode('RECTANGLE', store.state.currentPageId, { name: 'Unsaved' })
  store.markDocumentChanged()

  await store.persistRecoveryNow()
  const [copy] = await getRecoveryStore().list()
  const restored = await settle(restoreRecoverySnapshot(copy.id))

  expect(getActiveStore()).toBe(restored)
  expect(restored.graph.getChildren(restored.state.currentPageId).map(({ name }) => name)).toEqual([
    'Unsaved'
  ])
})
