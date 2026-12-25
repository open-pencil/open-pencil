import { useEventListener } from '@vueuse/core'
import { ref, type Ref } from 'vue'

export interface StopDragOptions {
  /** A stop was pressed. */
  select: (index: number) => void
  /** The pressed stop moved to `position` along the bar, from 0 to 1. */
  drag: (index: number, position: number) => void
}

/** Drags a gradient's stops along `bar`, which holds the pointer from the press on. */
export function useStopDrag(
  bar: Readonly<Ref<HTMLElement | null>>,
  { select, drag }: StopDragOptions
) {
  const draggingIndex = ref<number | null>(null)

  function stopPointerDown(index: number, event: PointerEvent) {
    select(index)
    draggingIndex.value = index
    bar.value?.setPointerCapture(event.pointerId)
  }

  useEventListener(bar, 'pointermove', (event: PointerEvent) => {
    const el = bar.value
    if (!el || draggingIndex.value === null || !el.hasPointerCapture(event.pointerId)) return
    const rect = el.getBoundingClientRect()
    drag(draggingIndex.value, Math.max(0, Math.min(1, (event.clientX - rect.left) / rect.width)))
  })
  useEventListener(bar, ['pointerup', 'pointercancel'], () => {
    draggingIndex.value = null
  })

  return { draggingIndex, stopPointerDown }
}
