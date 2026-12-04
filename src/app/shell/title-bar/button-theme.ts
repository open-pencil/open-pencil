import { platform } from '@tauri-apps/plugin-os'
import * as v from 'valibot'
import { shallowRef } from 'vue'

import { followDesktopValue } from '@/app/shell/title-bar/follow'
import { IS_TAURI } from '@/constants'

/** A state the GTK theme draws a window button in. */
export type ButtonState = 'normal' | 'hover' | 'pressed' | 'backdrop'

/** A window button picture the GTK theme draws; `restore` is the maximized window's maximize. */
export type ThemedButton = 'minimize' | 'maximize' | 'restore' | 'close'

const BUTTON_STATES: readonly ButtonState[] = ['normal', 'hover', 'pressed', 'backdrop']
const THEMED_BUTTONS: readonly ThemedButton[] = ['minimize', 'maximize', 'restore', 'close']

/** One button's pictures, as PNG bytes, in each state. */
const buttonFilesSchema = v.object({
  normal: v.array(v.number()),
  hover: v.array(v.number()),
  pressed: v.array(v.number()),
  backdrop: v.array(v.number())
})

/** The GTK title bar's button size, the room between the buttons and from the window's edges. */
const buttonMetricsSchema = v.object({
  width: v.number(),
  height: v.number(),
  gap: v.number(),
  insetLeft: v.number(),
  insetRight: v.number()
})

/** What `window_button_theme` sends: sizes in CSS pixels and each picture as PNG bytes. */
const buttonThemeFilesSchema = v.nullable(
  v.object({
    ...buttonMetricsSchema.entries,
    minimize: buttonFilesSchema,
    maximize: buttonFilesSchema,
    restore: buttonFilesSchema,
    close: buttonFilesSchema
  })
)

type ButtonFiles = v.InferOutput<typeof buttonFilesSchema>
type ButtonMetrics = v.InferOutput<typeof buttonMetricsSchema>
type ButtonThemeFiles = v.InferOutput<typeof buttonThemeFilesSchema>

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

function pictureURL(bytes: number[]): string {
  return URL.createObjectURL(new Blob([Uint8Array.from(bytes)], { type: 'image/png' }))
}

function revoke(theme: WindowButtonTheme | null): void {
  if (!theme) return
  for (const button of THEMED_BUTTONS)
    for (const state of BUTTON_STATES) URL.revokeObjectURL(theme.pictures[button][state])
}

function pictures(files: ButtonFiles): Record<ButtonState, string> {
  return {
    normal: pictureURL(files.normal),
    hover: pictureURL(files.hover),
    pressed: pictureURL(files.pressed),
    backdrop: pictureURL(files.backdrop)
  }
}

function follow(files: ButtonThemeFiles): void {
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
  followDesktopValue(
    'window_button_theme',
    'window-button-theme',
    buttonThemeFilesSchema,
    follow
  ).catch((error: unknown) => {
    console.warn('[Window] Failed to read the theme window buttons', error)
  })
}
