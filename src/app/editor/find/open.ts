import type { EditorStore } from '@/app/editor/active-store'

/** The code editor with focus, which has a search of its own. */
function focusedCodeEditor(): Element | null {
  return document.activeElement?.closest('.cm-editor') ? document.activeElement : null
}

/**
 * Opens Find for the shortcut. The key is left to a focused code editor's own search, and to the
 * browser where Find cannot open.
 */
export function openFindFromKey(store: EditorStore): boolean {
  if (focusedCodeEditor()) return false
  return store.find.open()
}

/**
 * Opens Find for the menu. The desktop's native menu takes the shortcut before the page sees it,
 * so with a code editor focused the key is handed on to it.
 */
export function openFindFromMenu(store: EditorStore): void {
  const codeEditor = focusedCodeEditor()
  if (!codeEditor) {
    store.find.open()
    return
  }
  const mac = navigator.platform.startsWith('Mac')
  codeEditor.dispatchEvent(
    new KeyboardEvent('keydown', {
      key: 'f',
      code: 'KeyF',
      metaKey: mac,
      ctrlKey: !mac,
      bubbles: true,
      cancelable: true
    })
  )
}
