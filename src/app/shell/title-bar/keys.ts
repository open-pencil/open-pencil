import {
  detectPlatform,
  matchesKeyboardEvent,
  parseKeyboardEvent,
  type HotkeyChord,
  type HotkeyPlatform
} from '@tanstack/hotkeys'
import { isEqual } from 'es-toolkit'

/** Opens the main menu in the tab bar and closes it again, as F10 does in Zed and GNOME's apps. */
export const MAIN_MENU_SHORTCUT: HotkeyChord = 'F10'

/** Opens the main menu in the tab bar, as Alt+F opens Chrome's and Edge's. */
export const MAIN_MENU_ACCESS_KEY: HotkeyChord = 'Alt+F'

/** Switches the app window between full screen and windowed, as F11 does in browsers and editors. */
export const FULLSCREEN_SHORTCUT: HotkeyChord = 'F11'

/** Whether the event is the full screen key pressed on its own, with no modifier held. */
export function fullscreenKey(
  event: KeyboardEvent,
  platform: HotkeyPlatform = detectPlatform()
): boolean {
  return matchesKeyboardEvent(event, FULLSCREEN_SHORTCUT, platform)
}

/**
 * Whether the event is Alt going down or up with no other modifier held: AltGr, which Windows
 * sends as Ctrl+Alt, is not. A chord names only keys pressed with modifiers, so the parsed event
 * says it: Alt itself as the key, with Alt held while it goes down and nothing held as it comes up.
 */
function altAlone(event: KeyboardEvent, platform: HotkeyPlatform): boolean {
  const { key, modifiers } = parseKeyboardEvent(event, platform)
  const held = event.type === 'keydown' ? ['Alt'] : []
  return key === 'Alt' && isEqual(modifiers, held)
}

/** What a key press asks of the main menu: to open or close (F10), or to open (Alt+F). */
export function mainMenuKey(
  event: KeyboardEvent,
  platform: HotkeyPlatform = detectPlatform()
): 'toggle' | 'open' | null {
  if (matchesKeyboardEvent(event, MAIN_MENU_SHORTCUT, platform)) return 'toggle'
  if (matchesKeyboardEvent(event, MAIN_MENU_ACCESS_KEY, platform)) return 'open'
  return null
}

/**
 * Tells Alt pressed and released on its own, which focuses the main menu's button as in Chrome,
 * Firefox, and VS Code, from Alt held for anything else. Any other key, a pointer press, move, or
 * wheel turn while it is down, or the window losing focus, cancels the tap; so do Alt+click and
 * Alt+drag, Alt shortcuts, holding Alt to measure while moving over the canvas, and AltGr.
 */
export function createAltTap(platform: HotkeyPlatform = detectPlatform()) {
  let pressed = false
  return {
    keydown(event: KeyboardEvent) {
      // Held, Alt repeats; only its first press can start a tap, or a cancelled one would restart.
      if (event.repeat) return
      pressed = altAlone(event, platform)
    },
    /**
     * What this release is: the end of a tap, Alt let go after anything else, or another key. The
     * caller marks both kinds of Alt release handled: Windows takes an unhandled one as the key to
     * its window menu, which then catches Enter and the arrows unseen.
     */
    keyup(event: KeyboardEvent): 'tap' | 'alt' | null {
      const alt = altAlone(event, platform)
      const tapped = pressed && alt
      pressed = false
      if (tapped) return 'tap'
      return alt ? 'alt' : null
    },
    /** Ends a tap in progress; an arrow, so it can be passed as a listener. */
    cancel: () => {
      pressed = false
    }
  }
}
