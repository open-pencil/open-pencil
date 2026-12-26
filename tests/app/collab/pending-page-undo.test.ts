import { expect, test } from 'bun:test'

import {
  editsFile,
  FILE_SCREENS,
  layerNamed,
  pageOf,
  savedScreens,
  withFileTabs,
  type FileTab
} from '#tests/helpers/collab/file-room'

interface Peers {
  /** Deletes the screens and undoes it. */
  deleting: FileTab
  other: FileTab
}

/** Which peers have loaded the screens, or edited them, when one deletes the page. */
const situations: Record<string, (peers: Peers, screens: string) => Promise<string[]>> = {
  'neither peer has loaded': async () => FILE_SCREENS,
  'only the deleting peer has loaded': async ({ deleting }, screens) => {
    await deleting.store.loadPageNodes(screens)
    return FILE_SCREENS
  },
  'only the other peer has loaded and edited': async ({ other }, screens) => {
    await other.store.loadPageNodes(screens)
    other.store.graph.updateNode(layerNamed(other, 'Card').id, { name: 'Edited' })
    return ['Backdrop', 'Edited', 'Panel']
  }
}

for (const [situation, prepare] of Object.entries(situations)) {
  test(`a page ${situation} is whole in both saves once its deletion is undone`, async () => {
    await withFileTabs(await editsFile(), async (open, settle) => {
      const deleting = await open()
      const other = await open()
      const screens = pageOf(deleting, 'Screens')
      const expected = await prepare({ deleting, other }, screens)
      await settle()

      deleting.store.deletePage(screens)
      await settle()
      expect(other.store.graph.getNode(screens)).toBeUndefined()
      for (const replay of ['undo', 'redo', 'undo'] as const) {
        deleting.store.undo[replay]()
        await settle()
      }

      for (const peer of [deleting, other]) expect(await savedScreens(peer)).toEqual(expected)
    })
  })
}
