import { roomForStore } from '@/app/collab/rooms'
import { getActiveEditorStore, type EditorStore } from '@/app/editor/active-store'

/**
 * Publishes a canvas's cursor to the room its own tab is in, and no other; the room publishes
 * the tab's selection itself, shown or not (`openRoomSession`).
 *
 * Canvases read the editor through a proxy that follows the active tab, which no room is keyed
 * by. Every canvas is keyed by its tab, so the tab's own store is the active one while it mounts.
 */
export function useCanvasCollaborationAwareness(store: EditorStore) {
  const tabStore = getActiveEditorStore()

  function updateCursor(cx: number, cy: number) {
    store.state.cursorCanvasX = cx
    store.state.cursorCanvasY = cy
    roomForStore(tabStore)?.updateCursor(cx, cy, tabStore.state.currentPageId)
  }

  return { updateCursor }
}
