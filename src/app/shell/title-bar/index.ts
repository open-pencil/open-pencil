import { invoke } from '@tauri-apps/api/core'
import { getCurrentWindow } from '@tauri-apps/api/window'
import { platform } from '@tauri-apps/plugin-os'
import { computed, shallowRef, watch, type StyleValue } from 'vue'

import { updateWindowFrame } from '@/app/settings/preferences/appearance'
import { appPreferences } from '@/app/settings/preferences/store'
import { IS_TAURI } from '@/constants'

const PLATFORM = IS_TAURI ? platform() : undefined

/**
 * What frames the desktop window's tab bar. On macOS the native traffic lights are drawn over its
 * leading end (`desktop/src/lib.rs`); with `window-controls` the tab bar is the title bar and has
 * the app's own minimize, maximize, and close buttons, in a window without decorations on Windows
 * and in GTK's frame on Linux (`desktop/src/system/frame.rs`); with `system` the window
 * manager's title bar sits above it, and the browser has neither.
 */
export type TitleBar = 'traffic-lights' | 'window-controls' | 'system'

/** Linux window managers differ in what they draw, so only there the frame is a setting. */
export const WINDOW_FRAME_CHOOSABLE = PLATFORM === 'linux'

export const windowFramePreference = computed({
  get: () => appPreferences.value.appearance.windowFrame,
  set: updateWindowFrame
})

export const titleBar = computed<TitleBar>(() => {
  switch (PLATFORM) {
    case 'macos':
      return 'traffic-lights'
    case 'windows':
      return 'window-controls'
    case 'linux':
      return windowFramePreference.value === 'compact' ? 'window-controls' : 'system'
    default:
      return 'system'
  }
})

/**
 * Whether the tab bar starts with the main menu. A tab bar that is the title bar leaves no room for
 * the window's menu bar: Windows draws none in a window without decorations, and Linux's compact
 * frame hides it, so the menus sit behind one button as in Chrome and Zed. macOS keeps its menus in
 * the system's menu bar.
 */
export const menusInTabBar = computed(() => titleBar.value === 'window-controls')

/** Whether the tab bar is the window's title bar: it drags the window and is as tall as Figma's. */
export const tabBarIsTitleBar = computed(() => titleBar.value !== 'system')

/** Whether the window fills the screen, which hides the window buttons, and whether it is maximized. */
export const windowState = shallowRef({ fullscreen: false, maximized: false })

/** Whether the window buttons are on the tab bar: a fullscreen window has none. */
export const windowButtonsShown = computed(
  () => tabBarIsTitleBar.value && !windowState.value.fullscreen
)

if (PLATFORM === 'macos' || PLATFORM === 'windows' || PLATFORM === 'linux') {
  const window = getCurrentWindow()
  // Resizes come in bursts while the window enters or leaves fullscreen, and nothing orders the
  // answers, so only the latest query's answer counts.
  let latestQuery = 0
  const sync = async () => {
    const query = ++latestQuery
    const [fullscreen, maximized] = await Promise.all([window.isFullscreen(), window.isMaximized()])
    if (query === latestQuery) windowState.value = { fullscreen, maximized }
  }
  void sync()
  void window.onResized(() => void sync())

  // Windows has no decorations from the start (`desktop/src/lib.rs`). On Linux GTK keeps drawing
  // the window's frame, and the compact setting swaps only its title bar for the tab bar; the
  // app keeps the choice and opens the window with it (`desktop/src/system/frame.rs`).
  if (PLATFORM === 'linux') {
    watch(
      titleBar,
      (frame) => {
        invoke('set_compact_window_frame', { compact: frame === 'window-controls' }).catch(
          (error: unknown) => {
            console.warn('[Window] Failed to change the window frame', error)
          }
        )
      },
      { immediate: true }
    )
  }
  // The menus in the tab bar replace the window's menu bar, which is hidden so that it takes no
  // keys: on Linux its accelerators would beat the page's shortcuts.
  if (PLATFORM !== 'macos') {
    watch(
      menusInTabBar,
      (inTabBar) => {
        invoke('set_native_menu_bar_shown', { shown: !inTabBar }).catch((error: unknown) => {
          console.warn('[Menu] Failed to show or hide the menu bar', error)
        })
      },
      { immediate: true }
    )
  }
}

/**
 * The traffic lights and Windows' caption buttons keep their native size and place whatever the
 * interface scale and reading direction, so their geometry is in pixels and on physical sides.
 * The row is the one `desktop/src/lib.rs` centres the traffic lights in.
 */
const TRAFFIC_LIGHTS_INSET_PX = 88
const TITLE_BAR_ROW_PX = 38

/** The tab bar's room for the traffic lights, while they are shown. */
export const titleBarStyle = computed<StyleValue>(() =>
  titleBar.value === 'traffic-lights' && windowButtonsShown.value
    ? { paddingLeft: `${TRAFFIC_LIGHTS_INSET_PX}px`, minHeight: `${TITLE_BAR_ROW_PX}px` }
    : {}
)

/** The title-bar row, for what has to cover exactly it. */
export const titleBarRowStyle: StyleValue = { height: `${TITLE_BAR_ROW_PX}px` }
