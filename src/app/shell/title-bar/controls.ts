import { invoke } from '@tauri-apps/api/core'
import { listen } from '@tauri-apps/api/event'
import { getCurrentWindow } from '@tauri-apps/api/window'
import { platform } from '@tauri-apps/plugin-os'
import { shallowRef } from 'vue'

import type { Rect } from '@open-pencil/scene-graph/primitives'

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
