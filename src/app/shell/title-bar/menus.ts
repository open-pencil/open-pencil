/**
 * Whether the tab bar starts with the main menu. A `window-controls` title bar has no room for
 * the window's own menu bar: Windows never draws one, and Linux's compact frame hides it. macOS
 * and Linux's system frame keep their native menus.
 */
export function menusBelongInTabBar(
  titleBar: 'traffic-lights' | 'window-controls' | 'system'
): boolean {
  return titleBar === 'window-controls'
}
