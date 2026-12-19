import type { Editor } from '@open-pencil/core'

function isEditableTarget(target: EventTarget | null | undefined): boolean {
  return (
    target instanceof HTMLInputElement ||
    target instanceof HTMLTextAreaElement ||
    (target instanceof HTMLElement && target.isContentEditable)
  )
}

export function isButtonActivation(event: KeyboardEvent): boolean {
  if (event.metaKey || event.ctrlKey || event.altKey || event.shiftKey) return false
  if (event.code !== 'Enter' && event.code !== 'Space') return false
  return event.composedPath().some((target) => target instanceof HTMLButtonElement)
}

export function isEditing(event: Event) {
  return event.composedPath().some(isEditableTarget)
}

export function hasDocumentTextSelection(): boolean {
  const selection = window.getSelection()
  return selection !== null && !selection.isCollapsed && selection.toString().length > 0
}

export function isInputElement(element: EventTarget | null | undefined): boolean {
  return (
    element instanceof HTMLInputElement ||
    element instanceof HTMLTextAreaElement ||
    (element instanceof HTMLElement && element.isContentEditable)
  )
}

/**
 * The layer of the live island that has focus, or null: its controls run in a shadow root, whose
 * host is the page's focused element.
 */
export function focusedIsland(): string | null {
  const host = document.activeElement?.closest<HTMLElement>('[data-island]')
  return host?.dataset.island ?? null
}

/** The frame played in place whose control has focus, or null. */
export function focusedPlayingFrame(editor: Pick<Editor, 'state'>): string | null {
  const island = focusedIsland()
  return island !== null && editor.state.playingFrames.has(island) ? island : null
}
