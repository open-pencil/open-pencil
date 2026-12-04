import { invoke } from '@tauri-apps/api/core'
import { listen } from '@tauri-apps/api/event'
import { platform } from '@tauri-apps/plugin-os'
import { shallowRef } from 'vue'

import { IS_TAURI } from '@/constants'

/** A state the GTK theme draws a window button in. */
export type ButtonState = 'normal' | 'hover' | 'pressed' | 'backdrop'

/** A window button picture the GTK theme draws; `restore` is the maximized window's maximize. */
export type ThemedButton = 'minimize' | 'maximize' | 'restore' | 'close'

const BUTTON_STATES: readonly ButtonState[] = ['normal', 'hover', 'pressed', 'backdrop']
const THEMED_BUTTONS: readonly ThemedButton[] = ['minimize', 'maximize', 'restore', 'close']

type ButtonFiles = Record<ButtonState, number[]>

/** The GTK title bar's button size, the room between the buttons and from the window's edges. */
interface ButtonMetrics {
  width: number
  height: number
  gap: number
  insetLeft: number
  insetRight: number
}

/** What `window_button_theme` sends: sizes in CSS pixels and each picture as PNG bytes. */
type ButtonThemeFiles = Record<ThemedButton, ButtonFiles> & ButtonMetrics

/** The GTK theme's window buttons: their metrics and picture URLs. */
export interface WindowButtonTheme extends ButtonMetrics {
  pictures: Record<ThemedButton, Record<ButtonState, string>>
}

/**
 * The window buttons as the GTK theme draws them (`desktop/src/system/frame/buttons.rs`), as
 * Chrome's are on Linux; `null` elsewhere, or until the theme has drawn them, when the tab bar
 * draws its own.
 */
export const windowButtonTheme = shallowRef<WindowButtonTheme | null>(null)

function pictureUrl(bytes: number[]): string {
  return URL.createObjectURL(new Blob([Uint8Array.from(bytes)], { type: 'image/png' }))
}

function revoke(theme: WindowButtonTheme | null): void {
  if (!theme) return
  for (const button of THEMED_BUTTONS)
    for (const state of BUTTON_STATES) URL.revokeObjectURL(theme.pictures[button][state])
}

function pictures(files: ButtonFiles): Record<ButtonState, string> {
  return {
    normal: pictureUrl(files.normal),
    hover: pictureUrl(files.hover),
    pressed: pictureUrl(files.pressed),
    backdrop: pictureUrl(files.backdrop)
  }
}

function follow(files: ButtonThemeFiles | null): void {
  revoke(windowButtonTheme.value)
  windowButtonTheme.value = files && {
    width: files.width,
    height: files.height,
    gap: files.gap,
    insetLeft: files.insetLeft,
    insetRight: files.insetRight,
    pictures: {
      minimize: pictures(files.minimize),
      maximize: pictures(files.maximize),
      restore: pictures(files.restore),
      close: pictures(files.close)
    }
  }
}

if (IS_TAURI && platform() === 'linux') {
  invoke<ButtonThemeFiles | null>('window_button_theme')
    .then(follow)
    .catch((error: unknown) => {
      console.warn('[Window] Failed to read the theme window buttons', error)
    })
  void listen<ButtonThemeFiles | null>('window-button-theme', (event) => follow(event.payload))
}
