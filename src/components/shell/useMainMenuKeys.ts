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
  let returnFocus: HTMLElement | null = null
  /** Set while a menu the keys opened mounts, so its first item takes focus, as F10 selects File. */
  let openedByKeys = false

  const buttonElement = () => button.value

  /** On the button an Alt tap already put focus there, and remembered where it came from. */
  function rememberFocus() {
    const active = document.activeElement
    if (active === buttonElement()) return
    returnFocus = active instanceof HTMLElement ? active : null
  }

  /** Where focus cannot go back, such as the page itself when nothing had it, it leaves the button. */
  function restoreFocus() {
    const target = returnFocus
    returnFocus = null
    if (target?.isConnected) target.focus()
    const element = buttonElement()
    if (document.activeElement === element) element?.blur()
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
      if (openMenu.value) {
        openMenu.value = ''
        return
      }
      if (overlays?.holdsKeys()) return
      const element = buttonElement()
      if (!element) return
      if (document.activeElement === element) {
        restoreFocus()
        return
      }
      rememberFocus()
      element.focus()
    },
    { capture: true }
  )

  useEventListener(window, ['pointerdown', 'pointermove', 'wheel'], altTap.cancel, {
    capture: true,
    passive: true
  })
  useEventListener(window, 'blur', altTap.cancel)
  // Focus that leaves the button for anything but its menu was placed by Tab or a click, not the keys.
  useEventListener(button, 'focusout', () => {
    if (!openMenu.value) returnFocus = null
  })
  // A click elsewhere places focus itself, so the menu returns it to its button as after any click.
  useEventListener(
    window,
    'pointerdown',
    (event) => {
      const target = event.target
      if (openMenu.value || (target instanceof Node && buttonElement()?.contains(target))) return
      returnFocus = null
    },
    { capture: true, passive: true }
  )

  return {
    /** For the menu's `open-auto-focus`, whose target is the menu: the keys select its first item. */
    focusFirstItem(event: Event) {
      const keys = openedByKeys
      openedByKeys = false
      const first =
        keys && event.target instanceof HTMLElement
          ? event.target.querySelector<HTMLElement>('[role="menuitem"]')
          : null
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
