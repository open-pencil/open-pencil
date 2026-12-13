import { useEventListener } from '@vueuse/core'
import type { Ref } from 'vue'

import { useOpenOverlays } from '@open-pencil/vue/lifecycle/overlays'

import { createAltTap, mainMenuKey } from '@/app/shell/title-bar/keys'

/**
 * The keyboard's way into the main menu in the tab bar, where Windows and Linux's compact title bar
 * have no menu bar for Alt and F10 to reach. F10 opens and closes the menu and Alt+F opens it; Alt
 * pressed and released on its own focuses its button, from which Enter, Space, or Down opens it,
 * and a second tap or Escape goes back. Focus goes back to where the keys found it once the menu
 * closes, so Space and Enter reach the canvas again rather than pressing the button. Another open
 * dialog or menu keeps the keys to itself.
 */
export function useMainMenuKeys(
  openMenu: Ref<string>,
  menu: string,
  button: Readonly<Ref<HTMLElement | null>>
) {
  const overlays = useOpenOverlays()
  const altTap = createAltTap()
  /**
   * Where the keys found focus, kept only while the button has focus or the menu is open: Tab or a
   * click that moves focus anywhere else places it themselves, so the saved place is dropped.
   */
  let returnFocus: HTMLElement | null = null
  /** Set while a menu the keys opened mounts, so its first item takes focus, as F10 selects File. */
  let openedByKeys = false

  function rememberFocus() {
    const active = document.activeElement
    // On the button, an Alt tap already saved where focus came from.
    if (active === button.value) return
    returnFocus = active instanceof HTMLElement ? active : null
  }

  /** Focus goes back to the saved place; the button lets go of it even when there is none. */
  function restoreFocus() {
    const target = returnFocus
    returnFocus = null
    if (target?.isConnected) target.focus()
    if (document.activeElement === button.value) button.value?.blur()
  }

  function toggleButtonFocus() {
    const element = button.value
    if (!element) return
    if (document.activeElement === element) {
      restoreFocus()
      return
    }
    rememberFocus()
    element.focus()
  }

  useEventListener(
    window,
    'keydown',
    (event) => {
      altTap.keydown(event)
      const key = mainMenuKey(event)
      if (!key) return
      // Handled even where it does nothing: Windows takes an unhandled F10 or Alt+F to its window
      // menu, which then catches the next keys unseen, the Escape that would close a dialog too.
      event.preventDefault()
      if (event.repeat) return
      if (openMenu.value) {
        if (key === 'toggle') openMenu.value = ''
        return
      }
      if (overlays?.holdsKeys()) return
      rememberFocus()
      openedByKeys = true
      openMenu.value = menu
    },
    { capture: true }
  )

  useEventListener(
    window,
    'keyup',
    (event) => {
      const release = altTap.keyup(event)
      if (release) event.preventDefault()
      if (release !== 'tap') return
      if (openMenu.value) openMenu.value = ''
      else if (!overlays?.holdsKeys()) toggleButtonFocus()
    },
    { capture: true }
  )

  useEventListener(window, ['pointerdown', 'pointermove', 'wheel'], altTap.cancel, {
    capture: true,
    passive: true
  })
  useEventListener(window, 'blur', altTap.cancel)
  useEventListener(button, 'focusout', () => {
    // Into the open menu, focus is still the keys'; anywhere else, Tab or a click put it there.
    if (!openMenu.value) returnFocus = null
  })

  return {
    /** For the menu's `open-auto-focus`, whose target is the menu: the keys select its first item. */
    focusFirstItem(event: Event) {
      if (!openedByKeys) return
      openedByKeys = false
      if (!(event.target instanceof HTMLElement)) return
      const first = event.target.querySelector<HTMLElement>('[role="menuitem"]')
      if (!first) return
      event.preventDefault()
      first.focus()
    },
    /** For the menu's `close-auto-focus`: focus goes back where the keys found it, if they did. */
    returnFocusOnClose(event: Event) {
      if (!returnFocus) return
      event.preventDefault()
      restoreFocus()
    },
    /** For the menu's `interact-outside`: a press or focus outside the menu places focus itself. */
    forgetFocus() {
      returnFocus = null
    },
    /** Escape on the button: focus goes back where the keys found it, or leaves the button. */
    leaveButton: restoreFocus
  }
}
