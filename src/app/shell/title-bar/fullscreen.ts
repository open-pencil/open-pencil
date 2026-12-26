import { getCurrentWindow } from '@tauri-apps/api/window'
import { useEventListener, useFullscreen } from '@vueuse/core'
import { noop } from 'es-toolkit'

import { appPreferences } from '@/app/settings/preferences/store'
import { IS_TAURI } from '@/constants'

import { windowState } from './index'
import { fullscreenKey } from './keys'

let browserFullscreen: ReturnType<typeof useFullscreen> | undefined

function toggleBrowserFullscreen(): void {
  browserFullscreen ??= useFullscreen(document.documentElement)
  // A presentation holds fullscreen on its own element; toggling ours would move fullscreen to
  // the document and end the presentation while the window stays full screen. Exit whatever
  // element holds it instead, which also ends the presentation as its own exit does.
  const active = document.fullscreenElement
  if (active && active !== document.documentElement) {
    void document.exitFullscreen().catch(noop)
    return
  }
  void browserFullscreen.toggle().catch(noop)
}

/**
 * Switches the app window between full screen and windowed: the native window in the desktop
 * app, the page itself in a browser. In the desktop app the tracked `windowState` says which
 * side the window is on, so a press after the native key left the window stays correct.
 */
export function toggleFullscreenWindow(): void {
  if (IS_TAURI) {
    void getCurrentWindow().setFullscreen(!windowState.value.fullscreen)
    return
  }
  if (typeof document !== 'undefined') toggleBrowserFullscreen()
}

/**
 * The full screen key for the whole app, Home and editor alike: a shell key, not an editor
 * shortcut, so it also works while Settings is open and never reaches a text field's keys.
 * Handled even on repeat so the window manager's own F11 never fires twice; with the setting
 * off the key is left to the browser and the system.
 */
export function useFullscreenKey(): void {
  useEventListener(
    window,
    'keydown',
    (event) => {
      if (!fullscreenKey(event)) return
      if (!appPreferences.value.appearance.fullscreenShortcut) return
      event.preventDefault()
      if (event.repeat) return
      toggleFullscreenWindow()
    },
    { capture: true }
  )
}
