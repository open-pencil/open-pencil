import { afterEach, beforeEach, expect, spyOn, test } from 'bun:test'

import { repoPath } from '@open-pencil/test-support/paths'

import { openRemoteFile } from '@/app/document/io/url/open'
import {
  closeTab,
  createHomeTab,
  getTabForStore,
  getTabsSnapshot,
  openFileInNewTab
} from '@/app/tabs'

import { settle, useAutomationHandlerGlobals } from '#tests/helpers/automation/handlers'

useAutomationHandlerGlobals()

/** WebKit on macOS 27.3 refuses to read back a Blob made from over 100 MiB of bytes. */
let blobRead: ReturnType<typeof spyOn<Blob, 'arrayBuffer'>>
beforeEach(() => {
  blobRead = spyOn(Blob.prototype, 'arrayBuffer').mockRejectedValue(
    new DOMException('The I/O read operation failed.', 'NotReadableError')
  )
})
afterEach(() => blobRead.mockRestore())

const page = { version: '2.8', children: [{ type: 'frame', id: 'a', name: 'Card' }] }

test.each([
  ['slots.fig', () => Bun.file(repoPath('tests/fixtures/slots.fig')).bytes()],
  ['card.pen', async () => new TextEncoder().encode(JSON.stringify(page))]
])('opens %s from bytes already read without reading them back from a Blob', async (name, read) => {
  createHomeTab()
  const store = await settle(openFileInNewTab({ name, bytes: await read() }))
  try {
    expect(store.state.documentName).toBe(name.split('.')[0])
    expect(blobRead).not.toHaveBeenCalled()
  } finally {
    const tab = getTabForStore(store)
    if (tab) await closeTab(tab.id, 'discard')
  }
})

test('opens a design document from a web address without reading it back from a Blob', async () => {
  createHomeTab()
  await settle(
    openRemoteFile({
      kind: 'document',
      url: 'https://example.com/remote.pen',
      name: 'remote.pen',
      title: 'remote',
      contentType: 'application/octet-stream',
      bytes: new TextEncoder().encode(JSON.stringify(page))
    })
  )
  const tab = getTabsSnapshot().find(({ store }) => store.state.documentName === 'remote')
  try {
    expect(tab).toBeDefined()
    expect(blobRead).not.toHaveBeenCalled()
  } finally {
    if (tab) await closeTab(tab.id, 'discard')
  }
})
