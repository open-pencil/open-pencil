import { LogicalSize } from '@tauri-apps/api/dpi'
import { getCurrentWindow } from '@tauri-apps/api/window'
import { useElementSize } from '@vueuse/core'
import { clamp } from 'es-toolkit/math'
import { nextTick, toValue, watch, type MaybeRefOrGetter } from 'vue'

/**
 * The heights the permission window keeps to: its smallest in `desktop/src/host/permission.rs`,
 * and a cap past which the page scrolls. A question stays under the cap, as its plan or input
 * scrolls inside a box of its own (`detail` in `src/theme/permission.ts`).
 */
const MIN_WINDOW_HEIGHT = 160
const MAX_WINDOW_HEIGHT = 560

/**
 * Keeps the permission window the height of what `target` shows, and shows the window, which the
 * app opens and keeps hidden, once a question is drawn and fitted, so the person never sees it
 * empty or at the wrong size. The target keeps its own height whatever the window's, or the two
 * would follow each other down.
 */
export function usePermissionWindow(
  target: MaybeRefOrGetter<HTMLElement | null | undefined>,
  question: MaybeRefOrGetter<number | null>
) {
  const win = getCurrentWindow()
  // Each height reads the window before it resizes it; only the latest one resizes.
  let latest = 0

  async function fit(shown: number) {
    if (shown <= 0) return
    const measured = ++latest
    const [inner, scale] = await Promise.all([win.innerSize(), win.scaleFactor()])
    if (measured !== latest) return
    // On macOS the window's inner size takes in its title bar, which the page does not get.
    const chrome = Math.max(0, inner.height / scale - window.innerHeight)
    const fitted = clamp(Math.ceil(shown + chrome), MIN_WINDOW_HEIGHT, MAX_WINDOW_HEIGHT)
    await win.setSize(new LogicalSize(window.innerWidth, fitted))
  }

  const report = (error: unknown) => console.error('[permission] could not fit the window', error)

  const { height } = useElementSize(target, undefined, { box: 'border-box' })
  watch(height, (shown) => void fit(shown).catch(report))

  watch(
    () => toValue(question),
    async (id) => {
      if (id === null) return
      try {
        await document.fonts.ready
        await nextTick()
        const element = toValue(target)
        if (element) await fit(element.getBoundingClientRect().height)
        // Answered or cancelled while it was fitted: the app has hidden the window already.
        if (toValue(question) !== id) return
        await win.unminimize()
        await win.show()
        // Settled while it was showing: nothing else would hide it again.
        if (toValue(question) === null) {
          await win.hide()
          return
        }
        await win.setFocus()
      } catch (error) {
        report(error)
      }
    },
    { immediate: true, flush: 'post' }
  )
}
