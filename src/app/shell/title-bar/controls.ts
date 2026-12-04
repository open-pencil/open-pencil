import { invoke } from '@tauri-apps/api/core'
import { listen } from '@tauri-apps/api/event'
import { getCurrentWindow } from '@tauri-apps/api/window'
import { platform } from '@tauri-apps/plugin-os'
import * as v from 'valibot'
import { shallowRef } from 'vue'

import type { Rect } from '@open-pencil/scene-graph/primitives'

import { followDesktopValue } from '@/app/shell/title-bar/follow'
import {
  DEFAULT_WINDOW_BUTTON_LAYOUT,
  parseWindowButtonLayout,
  type WindowButtonLayout
} from '@/app/shell/title-bar/layout'
import { IS_TAURI } from '@/constants'

/**
 * The window buttons the tab bar ends with while it is the title bar. Closing asks the window to
 * close, so unsaved documents are asked about as for any other close (`src/app/document/close`).
 */
export function minimizeWindow(): void {
  void getCurrentWindow().minimize()
}

export function toggleMaximizeWindow(): void {
  void getCurrentWindow().toggleMaximize()
}

export function closeWindow(): void {
  void getCurrentWindow().close()
}

/**
 * Windows 11 shows its snap layouts when the pointer rests on the window's maximize button, which
 * it finds by asking the window, not the page. `desktop/src/system/snap_layouts.rs` keeps a native
 * window over our maximize button that answers as one, so it also takes the button's hover and
 * clicks; it reports the hover back here.
 */
export const SNAP_LAYOUTS = IS_TAURI && platform() === 'windows'

/** Whether the pointer is over the native window that stands in for the maximize button. */
export const maximizeHovered = shallowRef(false)

if (SNAP_LAYOUTS) {
  void listen<boolean>('snap-layouts:hover', (event) => {
    maximizeHovered.value = event.payload
  })
}

/** Where the maximize button is, in the window's physical pixels, or `null` while it is hidden. */
export function setMaximizeButtonBounds(bounds: Rect | null): void {
  if (!SNAP_LAYOUTS) return
  if (bounds === null) maximizeHovered.value = false
  void invoke('set_maximize_button_bounds', { bounds })
}

/**
 * Which window buttons the tab bar draws on each side. Windows' are fixed; on Linux they follow
 * the system's layout, as GTK apps' title bars do (`desktop/src/system/frame.rs`).
 */
export const windowButtonLayout = shallowRef<WindowButtonLayout>(DEFAULT_WINDOW_BUTTON_LAYOUT)

if (IS_TAURI && platform() === 'linux') {
  // An empty layout shows no buttons, as GTK's own title bars do; `null` means there is none.
  const follow = (layout: string | null) => {
    if (layout !== null) windowButtonLayout.value = parseWindowButtonLayout(layout)
  }
  followDesktopValue(
    'window_button_layout',
    'window-button-layout',
    v.nullable(v.string()),
    follow
  ).catch((error: unknown) => {
    console.warn('[Window] Failed to read the window button layout', error)
  })
}
