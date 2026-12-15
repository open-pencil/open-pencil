/** A window button the tab bar can draw. */
export type WindowButton = 'minimize' | 'maximize' | 'close'

/** Which window buttons sit at each physical end of the tab bar. */
export interface WindowButtonLayout {
  left: WindowButton[]
  right: WindowButton[]
}

const WINDOW_BUTTONS = new Set<string>(['minimize', 'maximize', 'close'])

/** GNOME's default, used until the system's layout is known. */
export const DEFAULT_WINDOW_BUTTON_LAYOUT: WindowButtonLayout = {
  left: [],
  right: ['minimize', 'maximize', 'close']
}

function buttons(side: string | undefined): WindowButton[] {
  return (side ?? '')
    .split(',')
    .map((name) => name.trim())
    .filter((name): name is WindowButton => WINDOW_BUTTONS.has(name))
}

/**
 * Reads GTK's `gtk-decoration-layout`, such as `appmenu:minimize,maximize,close`: the names before
 * the colon sit on the left and the rest on the right. Names the tab bar has no button for, such
 * as `appmenu`, `icon`, and `spacer`, are left out.
 */
export function parseWindowButtonLayout(layout: string): WindowButtonLayout {
  const [left, right] = layout.split(':')
  return { left: buttons(left), right: buttons(right) }
}
