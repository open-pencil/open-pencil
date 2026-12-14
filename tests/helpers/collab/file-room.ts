import type * as Y from 'yjs'

import { readFigFile } from '@open-pencil/core/io/formats/fig'
import { expectDefined } from '@open-pencil/test-support/assert'
import { createMemoryRooms } from '@open-pencil/test-support/collab/memory-transport'

import { openRoomSession, type RoomSession } from '@/app/collab/session'
import { createEditorStore, type EditorStore } from '@/app/editor/session'

const ROOM = 'cccccccccccccccccccccccccccccccc'

/** A tab that opened the file and follows the room. */
export interface FileTab {
  store: EditorStore
  session: RoomSession
  /** The pages this tab loaded from its file after opening, by name. */
  loaded: string[]
  /** How many layers the room holds, as this tab's copy of it has them. */
  nodes: () => number
}

/**
 * Opens a `.fig` in tabs that share one room, as tabs of a Cloud document do: each opens its
 * first page, the first tab seeds the room with what it has loaded, and later tabs follow it.
 */
export async function withFileTabs(
  bytes: Uint8Array,
  run: (open: () => Promise<FileTab>, settle: () => Promise<void>) => Promise<void>
): Promise<void> {
  const rooms = createMemoryRooms()
  const tabs: FileTab[] = []
  try {
    await run(async () => {
      const graph = await readFigFile(new File([bytes.slice()], 'Kit.fig'), {
        populate: 'first-page'
      })
      const store = createEditorStore(graph)
      const loaded: string[] = []
      store.onEditorEvent('page:loading', (pageId) => {
        loaded.push(store.graph.getNode(pageId)?.name ?? pageId)
      })
      let room: Y.Doc | undefined
      const session = openRoomSession({
        roomId: ROOM,
        store,
        origin: 'shared',
        holdsDocument: true,
        leavable: false,
        openSavedCopy: (_roomId, ydoc) => {
          room = ydoc
          return { whenSynced: Promise.resolve(), destroy: () => undefined }
        },
        joinRoom: rooms.join
      })
      const tab: FileTab = {
        store,
        session,
        loaded,
        nodes: () => expectDefined(room, 'room').getMap('nodes').size
      }
      tabs.push(tab)
      await rooms.settle()
      if (!session.roomHasDocument()) {
        session.shareDocument()
        await rooms.settle()
      }
      return tab
    }, rooms.settle)
  } finally {
    for (const { session, store } of tabs) {
      session.dispose()
      store.dispose()
    }
  }
}
