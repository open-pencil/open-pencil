import { useEventListener } from '@vueuse/core'
import { ref, watch, type Ref } from 'vue'

export interface StopDragOptions {
  /** How many stops there are; a drag ends when it changes, as its index may name another stop. */
  count: () => number
  /** Where a stop is along the bar, from 0 to 1. */
  position: (index: number) => number
  /** A stop was pressed. */
  select: (index: number) => void
  /**
   * The pressed stop moved to `position` along the bar, or back to where it was pressed when the
   * system takes the pointer.
   */
  drag: (index: number, position: number) => void
}

/** Drags a gradient's stops along `bar`, which holds the pointer from the press on. */
export function useStopDrag(
  bar: Readonly<Ref<HTMLElement | null>>,
  { count, position, select, drag }: StopDragOptions
) {
  const draggingIndex = ref<number | null>(null)
  let pressedAt = 0
  let moved = false

  watch(
    count,
    () => {
      draggingIndex.value = null
    },
    { flush: 'sync' }
  )

  function stopPointerDown(index: number, event: PointerEvent) {
    select(index)
    draggingIndex.value = index
    pressedAt = position(index)
    moved = false
    bar.value?.setPointerCapture(event.pointerId)
  }

  useEventListener(bar, 'pointermove', (event: PointerEvent) => {
    const el = bar.value
    if (!el || draggingIndex.value === null || !el.hasPointerCapture(event.pointerId)) return
    moved = true
    const rect = el.getBoundingClientRect()
    drag(draggingIndex.value, Math.max(0, Math.min(1, (event.clientX - rect.left) / rect.width)))
  })
  useEventListener(bar, 'pointerup', () => {
    draggingIndex.value = null
  })
  useEventListener(bar, 'pointercancel', () => {
    const index = draggingIndex.value
    draggingIndex.value = null
    if (index !== null && moved) drag(index, pressedAt)
  })

  return { draggingIndex, stopPointerDown }
}
