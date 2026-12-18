import { useEventListener } from '@vueuse/core'
import type { Ref } from 'vue'

import { createWheelSteps, PINCH_SCALE_EXPONENT } from '@open-pencil/vue/shared/input'

import type { useTimelineScale } from './scale'

/**
 * Trackpad and wheel navigation over the timeline, read as the canvas reads them: a pinch, or ⌘
 * or Ctrl with the wheel, zooms about the pointer; a sideways swipe, or Shift with the wheel,
 * scrolls through time; an up or down swipe scrolls the rows as the page would. `lanesStart` is
 * where the lanes begin on screen, past the row headers.
 */
export function useTimelineWheel(
  target: Ref<HTMLElement | null>,
  scale: ReturnType<typeof useTimelineScale>,
  lanesStart: () => number
) {
  const steps = createWheelSteps()

  useEventListener(
    target,
    'wheel',
    (event: WheelEvent) => {
      const step = steps(event)
      if (step.kind === 'zoom') {
        event.preventDefault()
        scale.zoomBy(step.scale, event.clientX - lanesStart())
        return
      }
      // Up and down is left to the rows, which scroll as any list does.
      if (Math.abs(step.dx) <= Math.abs(step.dy)) return
      event.preventDefault()
      scale.panBy(step.dx)
    },
    { passive: false }
  )

  // WebKit reports a pinch as gesture events, each with its scale since the pinch began.
  let pinched = 1
  useEventListener(target, 'gesturestart' as keyof HTMLElementEventMap, (event: Event) => {
    event.preventDefault()
    pinched = 1
  })
  useEventListener(target, 'gesturechange' as keyof HTMLElementEventMap, (event: Event) => {
    event.preventDefault()
    const gesture = event as GestureEvent
    scale.zoomBy((gesture.scale / pinched) ** PINCH_SCALE_EXPONENT, gesture.clientX - lanesStart())
    pinched = gesture.scale
  })
}
