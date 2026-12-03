import { useEventListener } from '@vueuse/core'
import { computed, type Ref } from 'vue'

import type { Editor } from '@open-pencil/core'

import { useNavigationSettle } from '#vue/shared/input/navigation-settle'
import { createRafScheduler } from '#vue/shared/input/raf-scheduler'
import { PINCH_SCALE_EXPONENT } from '#vue/shared/input/wheel'

/**
 * Zooms on WebKit pinch gestures, which WebKit reports as gesture events instead of Ctrl+wheel.
 * The Linux desktop app replays WebKitGTK's touchpad pinches as the same events. It listens on the canvas's container, so pinches over layers laid on the canvas, such as
 * Preview's live controls and comment pins, zoom it too; they can forward wheel events, but not
 * gestures. A pinch on a touch screen, which WebKit on iOS reports as touches too, is left to the
 * touch handler that `touchPinching` reports. A pinch navigates as a Ctrl+wheel pinch does, so a
 * frame replays what is drawn instead of drawing anew, and settles once it pauses.
 */
export function setupGestureZoom(
  canvasRef: Ref<HTMLCanvasElement | null>,
  editor: Editor,
  zoomSpeed: () => number = () => 1,
  touchPinching: () => boolean = () => false
) {
  const surface = computed(() => canvasRef.value?.parentElement ?? null)
  let gestureStartZoom = 1
  let pendingGesture: { scale: number; sx: number; sy: number } | null = null
  const { navigate, scheduleSettle } = useNavigationSettle(editor)

  function flushGesture() {
    const pending = pendingGesture
    pendingGesture = null
    if (!pending) return
    // The touch pinch took over after this step began navigating; it settles here, as the touch
    // pinch may end without a move of its own.
    if (touchPinching()) {
      scheduleSettle()
      return
    }
    editor.setHoveredNode(null)
    const { scale, sx, sy } = pending
    editor.setZoomAroundPoint(
      gestureStartZoom * scale ** (PINCH_SCALE_EXPONENT * zoomSpeed()),
      sx,
      sy
    )
    scheduleSettle()
  }

  const gestureScheduler = createRafScheduler(flushGesture)

  useEventListener(
    surface,
    'gesturestart' as keyof HTMLElementEventMap,
    (e: Event) => {
      e.preventDefault()
      gestureStartZoom = editor.state.zoom
      pendingGesture = null
    },
    { passive: false }
  )
  useEventListener(
    surface,
    'gesturechange' as keyof HTMLElementEventMap,
    (e: Event) => {
      e.preventDefault()
      const ge = e as GestureEvent
      const canvas = canvasRef.value
      if (!canvas || touchPinching()) return
      navigate('zoom', performance.now())
      const rect = canvas.getBoundingClientRect()
      pendingGesture = {
        scale: ge.scale,
        sx: ge.clientX - rect.left,
        sy: ge.clientY - rect.top
      }
      gestureScheduler.schedule()
    },
    { passive: false }
  )
  useEventListener(
    surface,
    'gestureend' as keyof HTMLElementEventMap,
    (e: Event) => {
      e.preventDefault()
    },
    { passive: false }
  )
}
