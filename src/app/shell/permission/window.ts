import { LogicalSize } from '@tauri-apps/api/dpi'
import { getCurrentWindow } from '@tauri-apps/api/window'
import { useElementSize } from '@vueuse/core'
import { clamp } from 'es-toolkit/math'
import { watch, type MaybeRefOrGetter } from 'vue'

/**
 * The heights the permission window keeps to: its smallest in `desktop/src/host/permission.rs`,
 * and a cap past which the page scrolls. A question stays under the cap, as its plan or input
 * scrolls inside a box of its own (`detail` in `src/theme/permission.ts`).
 */
const MIN_WINDOW_HEIGHT = 160
const MAX_WINDOW_HEIGHT = 560

/**
 * Sizes the window to the height of what `target` shows, so no empty space sits under it. The
 * target keeps its own height whatever the window's, or the two would follow each other down.
 */
export function useFitWindowHeight(target: MaybeRefOrGetter<HTMLElement | null | undefined>) {
  const { height } = useElementSize(target, undefined, { box: 'border-box' })
  // Each height reads the window before it resizes it; only the latest one resizes.
  let latest = 0
  watch(height, async (shown) => {
    if (shown <= 0) return
    const measured = ++latest
    const win = getCurrentWindow()
    try {
      const [inner, scale] = await Promise.all([win.innerSize(), win.scaleFactor()])
      if (measured !== latest) return
      // On macOS the window's inner size takes in its title bar, which the page does not get.
      const chrome = Math.max(0, inner.height / scale - window.innerHeight)
      const fitted = Math.ceil(shown + chrome)
      await win.setSize(
        new LogicalSize(window.innerWidth, clamp(fitted, MIN_WINDOW_HEIGHT, MAX_WINDOW_HEIGHT))
      )
    } catch (error) {
      console.error('[permission] could not fit the window', error)
    }
  })
}
