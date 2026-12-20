import { LogicalSize } from '@tauri-apps/api/dpi'
import { getCurrentWindow } from '@tauri-apps/api/window'
import { useElementSize } from '@vueuse/core'
import { nextTick, toValue, watch, type MaybeRefOrGetter } from 'vue'

/** The permission window's smallest height, as `desktop/src/host/permission.rs` opens it. */
const MIN_WINDOW_HEIGHT = 160
/**
 * The most of the window's height a question's page takes, its title bar aside. The page keeps to
 * it as `--permission-max-height`: its plan or input shrinks and scrolls in a box of its own
 * (`detail` in `src/theme/permission.ts`), so its answers always stay in view.
 */
export const MAX_PAGE_HEIGHT = 540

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
    const fitted = Math.max(Math.ceil(Math.min(shown, MAX_PAGE_HEIGHT) + chrome), MIN_WINDOW_HEIGHT)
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
