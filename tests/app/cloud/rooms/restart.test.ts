import { describe, expect, spyOn, test } from 'bun:test'

import type { SceneGraph } from '@open-pencil/scene-graph'

import { restartCloudRoom } from '@/app/cloud/rooms/live'
import * as fig from '@/app/document/io/fig'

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
    const movedId = crypto.randomUUID()
    tab.setStorageDocumentSource({ ...binding, documentId: movedId }, 'Other')
    tab.graph.createNode('FRAME', tab.state.currentPageId, { name: 'Other' })
    read.release()
    await restarting

    expect(frameNames(tab)).toEqual(['Other'])
    expect(tab.getStorageBinding()?.documentId).toBe(movedId)
  })

  test('leaves a tab that moved to another document as the restored one is decoded', async () => {
    const tab = await openWindow()
    await editAndSave(await openWindow(), 'Restored')
    // The tab is bound to another document once the restored one is downloaded, while it decodes.
    const decode = fig.readFigDocument
    spyOn(fig, 'readFigDocument').mockImplementationOnce(async (...args) => {
      const decoded = await decode(...args)
      tab.setStorageDocumentSource({ ...binding, documentId: movedId }, 'Other')
      tab.graph.createNode('FRAME', tab.state.currentPageId, { name: 'Other' })
      decodes.push(decoded)
      return decoded
    })
    const decodes: SceneGraph[] = []
    const movedId = crypto.randomUUID()
    const release = spyOn(tab, 'releaseGraphResources')

    await restartCloudRoom(tab)

    expect(frameNames(tab)).toEqual(['Other'])
    expect(tab.getStorageBinding()?.documentId).toBe(movedId)
    // The document decoded for nothing gives up its reader worker and archive.
    expect(release.mock.calls.map(([graph]) => graph === decodes[0])).toEqual([true])
  })
})
