import { IS_BROWSER } from '@open-pencil/core/constants'

import { commitFocusedField } from '@/app/shell/menu/save-actions'

/** The presses `leaveTab` makes, which an overlay that follows its tab by itself can tell apart. */
const leaving = new WeakSet<Event>()

/**
 * What leaving a tab does, however the next one comes to the front: a click, a shortcut, or an
 * agent opening a document. The field being typed in commits to its own document, and open menus,
 * popovers, and dialogs close as a click elsewhere closes them: they float over the page, outside
 * the tab's editor that is kept while it is in the back.
 */
export function leaveTab(): void {
  commitFocusedField()
  if (!IS_BROWSER) return
  const press = new PointerEvent('pointerdown', { bubbles: true, button: 0, pointerType: 'mouse' })
  leaving.add(press)
  document.body.dispatchEvent(press)
}

/** Whether `event` is `leaveTab`'s press rather than the person's. */
export function isTabLeave(event: Event): boolean {
  return leaving.has(event)
}
