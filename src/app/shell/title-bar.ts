import { getCurrentWindow } from '@tauri-apps/api/window'
import { platform } from '@tauri-apps/plugin-os'
import { computed, shallowRef, type StyleValue } from 'vue'

import { IS_TAURI } from '@/constants'

/**
 * The macOS desktop window has no title bar of its own (`desktop/src/lib.rs`): the tab bar takes
 * its place, with the native traffic lights drawn over its leading end.
 */
export const OVERLAY_TITLE_BAR = IS_TAURI && platform() === 'macos'

/**
 * The traffic lights keep their native size and place on the left whatever the interface scale
 * and reading direction, so the space kept for them is in pixels and on the physical left. The
 * height is the row `desktop/src/lib.rs` centres them in.
 */
const TRAFFIC_LIGHTS_INSET_PX = 88
const TRAFFIC_LIGHTS_ROW_PX = 38

/** Whether the traffic lights sit over the tab bar; a fullscreen window hides them. */
export const trafficLightsVisible = shallowRef(OVERLAY_TITLE_BAR)

if (OVERLAY_TITLE_BAR) {
  const window = getCurrentWindow()
  // Resizes come in bursts while the window enters or leaves fullscreen, and nothing orders the
  // answers, so only the latest query's answer counts.
  let latestQuery = 0
  const sync = async () => {
    const query = ++latestQuery
    const fullscreen = await window.isFullscreen()
    if (query === latestQuery) trafficLightsVisible.value = !fullscreen
  }
  void sync()
  void window.onResized(() => void sync())
}

/** The tab bar's room for the traffic lights, while they are shown. */
export const titleBarStyle = computed<StyleValue>(() =>
  trafficLightsVisible.value
    ? { paddingLeft: `${TRAFFIC_LIGHTS_INSET_PX}px`, minHeight: `${TRAFFIC_LIGHTS_ROW_PX}px` }
    : {}
)

/** The title-bar row, for what has to cover exactly it. */
export const titleBarRowStyle: StyleValue = { height: `${TRAFFIC_LIGHTS_ROW_PX}px` }
