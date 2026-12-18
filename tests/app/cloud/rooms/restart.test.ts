import { describe, expect, test } from 'bun:test'

import { restartCloudRoom } from '@/app/cloud/rooms/live'

import { binding, frameNames, useStorageWindows } from '#tests/helpers/storage/windows'

const storage = useStorageWindows()
const { openWindow, editAndSave } = storage

describe('a room restarted after its document was restored', () => {
  test('leaves a tab that moved to another document as it is', async () => {
    const tab = await openWindow()
    // The document is restored to a version another window stored.
    await editAndSave(await openWindow(), 'Restored')
    const read = storage.provider.holdNextRead()

    const restarting = restartCloudRoom(tab)
    await read.reached
    // The tab is bound to another document while the restored one downloads.
    tab.setStorageDocumentSource({ ...binding, documentId: crypto.randomUUID() }, 'Other')
    tab.graph.createNode('FRAME', tab.state.currentPageId, { name: 'Other' })
    read.release()
    await restarting

    expect(frameNames(tab)).toEqual(['Other'])
  })
})
