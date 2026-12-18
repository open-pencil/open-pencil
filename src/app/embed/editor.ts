import type { RoomEditor } from '@open-pencil/collab'
import type { Editor } from '@open-pencil/core'

/**
 * The embed's editor as its document's room sees it. It never saves and nobody renames the
 * document from it, so the room's changes apply as they come.
 */
export function embedRoomEditor(editor: Editor): RoomEditor {
  return {
    get graph() {
      return editor.graph
    },
    isReadOnly: () => true,
    onEditorEvent: editor.onEditorEvent,
    requestRender: () => editor.requestRender(),
    refreshVariables: (scope) => editor.refreshVariables(scope),
    refreshDocumentSettings: () => editor.refreshDocumentSettings(),
    adoptChanges: (apply) => apply(),
    get currentPageId() {
      return editor.state.currentPageId
    },
    switchPage: (pageId) => editor.switchPage(pageId),
    get documentName() {
      return editor.state.documentName
    },
    setDocumentName: (name) => {
      editor.state.documentName = name
    },
    onDocumentRenamed: () => () => undefined
  }
}
