import { useMutationObserver, useResizeObserver } from '@vueuse/core'
import { computed, shallowRef, toValue, watch, type MaybeRefOrGetter } from 'vue'

import type { ToolbarDock } from '@/app/editor/toolbar/dock'
import { remToPx } from '@/app/shell/root-font-size'

/** The gap kept between the toolbar and a bar it makes way for. */
const CLEARANCE_GAP_REM = 0.5
/** The room kept under the toolbar, as far as `src/theme/toolbar.ts` docks it from the bottom. */
const BOTTOM_INSET_REM = 1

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

/** How a toolbar makes way for a bar: moved down, and no taller than the room left for it. */
interface ToolbarMove {
  y: number
  maxHeight: number | null
}

const AT_REST: ToolbarMove = { y: 0, maxHeight: null }

/**
 * Keeps the toolbar under `bar`, which stays in its corner, as either one moves or changes size.
 * The result is the style that puts it there; a toolbar without room under the bar scrolls.
 */
export function useToolbarClearance(
  toolbar: MaybeRefOrGetter<HTMLElement | null>,
  bar: MaybeRefOrGetter<HTMLElement | null>,
  dock: MaybeRefOrGetter<ToolbarDock>
) {
  const move = shallowRef(AT_REST)

  function findMove(element: HTMLElement, above: HTMLElement): ToolbarMove {
    const barBox = above.getBoundingClientRect()
    const gap = remToPx(CLEARANCE_GAP_REM)
    const box = element.getBoundingClientRect()
    const y = toolbarClearance(box, barBox, gap)
    const canvas = element.parentElement?.getBoundingClientRect()
    if (y === 0 || !canvas) return { y, maxHeight: null }
    const floor = canvas.bottom - remToPx(BOTTOM_INSET_REM)
    if (box.bottom + y <= floor) return { y, maxHeight: null }
    // Its dock places a shorter toolbar elsewhere, so the way down is measured again.
    const maxHeight = Math.max(0, floor - barBox.bottom - gap)
    element.style.maxHeight = `${maxHeight}px`
    return { y: barBox.bottom + gap - element.getBoundingClientRect().top, maxHeight }
  }

  function measure() {
    const element = toValue(toolbar)
    const above = toValue(bar)
    if (!element || !above) {
      move.value = AT_REST
      return
    }
    // Measured where its dock alone puts it, then given back the style it had.
    const { transform, maxHeight } = element.style
    element.style.transform = ''
    element.style.maxHeight = ''
    const next = findMove(element, above)
    element.style.transform = transform
    element.style.maxHeight = maxHeight
    if (next.y !== move.value.y || next.maxHeight !== move.value.maxHeight) move.value = next
  }

  // The canvas counts too: resizing it moves a docked toolbar without changing its size.
  useResizeObserver([toolbar, bar, () => toValue(toolbar)?.parentElement], measure)
  // Changing the interface's direction swaps the corners without resizing anything.
  useMutationObserver(() => document.documentElement, measure, { attributeFilter: ['dir'] })
  watch([() => toValue(toolbar), () => toValue(bar), () => toValue(dock)], measure, {
    flush: 'post'
  })
  return computed(() => {
    const { y, maxHeight } = move.value
    return {
      transform: y === 0 ? undefined : `translateY(${y}px)`,
      maxHeight: maxHeight === null ? undefined : `${maxHeight}px`
    }
  })
}
