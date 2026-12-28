import { useMutationObserver, useResizeObserver } from '@vueuse/core'
import { shallowRef, toValue, watch, type MaybeRefOrGetter } from 'vue'

import type { ToolbarDock } from '@/app/editor/toolbar/dock'
import { remToPx } from '@/app/shell/root-font-size'

/** The gap kept between the toolbar and a bar it makes way for. */
const CLEARANCE_GAP_REM = 0.5

/** A box on the page, in CSS pixels. */
export interface ClearanceBox {
  left: number
  right: number
  top: number
  bottom: number
}

/** How far down the toolbar moves to stay under a bar it would meet, and zero when it would not. */
export function toolbarClearance(toolbar: ClearanceBox, bar: ClearanceBox, gap: number): number {
  const meet =
    toolbar.left < bar.right &&
    bar.left < toolbar.right &&
    toolbar.top < bar.bottom + gap &&
    bar.top < toolbar.bottom + gap
  return meet ? bar.bottom + gap - toolbar.top : 0
}

/**
 * Keeps the toolbar under `bar`, which stays in its corner, as either one moves or changes size.
 * The result is applied to the toolbar as a downward `transform`, which measuring takes off again
 * to find where the toolbar would be without it.
 */
export function useToolbarClearance(
  toolbar: MaybeRefOrGetter<HTMLElement | null>,
  bar: MaybeRefOrGetter<HTMLElement | null>,
  dock: MaybeRefOrGetter<ToolbarDock>
) {
  const clearance = shallowRef(0)

  function measure() {
    const element = toValue(toolbar)
    const above = toValue(bar)
    if (!element || !above) {
      clearance.value = 0
      return
    }
    const { left, right, top, bottom } = element.getBoundingClientRect()
    const moved = new DOMMatrixReadOnly(getComputedStyle(element).transform).m42
    clearance.value = toolbarClearance(
      { left, right, top: top - moved, bottom: bottom - moved },
      above.getBoundingClientRect(),
      remToPx(CLEARANCE_GAP_REM)
    )
  }

  // The canvas counts too: resizing it moves a docked toolbar without changing its size.
  useResizeObserver([toolbar, bar, () => toValue(toolbar)?.parentElement], measure)
  // Changing the interface's direction swaps the corners without resizing anything.
  useMutationObserver(() => document.documentElement, measure, { attributeFilter: ['dir'] })
  watch([() => toValue(toolbar), () => toValue(bar), () => toValue(dock)], measure, {
    flush: 'post'
  })
  return clearance
}
