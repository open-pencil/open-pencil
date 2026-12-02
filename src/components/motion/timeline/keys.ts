/** Keys the playhead and the rows move by. */
const NAVIGATION_KEYS = new Set([
  'ArrowLeft',
  'ArrowRight',
  'ArrowUp',
  'ArrowDown',
  'Home',
  'End',
  'PageUp',
  'PageDown'
])

/**
 * Keeps a navigation key pressed in the timeline there, so it moves the playhead or the rows
 * rather than nudge the selection on the canvas, whose keys listen on the window. Shortcuts with
 * a modifier, such as undo, go on.
 */
export function keepNavigationKeys(event: KeyboardEvent) {
  if (NAVIGATION_KEYS.has(event.code) && !event.metaKey && !event.ctrlKey && !event.altKey)
    event.stopPropagation()
}
