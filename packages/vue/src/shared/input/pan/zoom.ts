import { tryOnScopeDispose, useEventListener } from '@vueuse/core'
import type { Ref } from 'vue'

import type { Editor } from '@open-pencil/core'

import { setupGestureZoom } from '#vue/shared/input/gesture'
import { useNavigationSettle } from '#vue/shared/input/navigation-settle'
import { createPanMomentum, pannedAfterPinch, type PanSample } from '#vue/shared/input/pan/momentum'
import type { DragState } from '#vue/shared/input/types'
import { setupWheelPanZoom } from '#vue/shared/input/wheel'

export function setupPanZoom(
  canvasRef: Ref<HTMLCanvasElement | null>,
  editor: Editor,
  drag: Ref<DragState | null>,
  pointer: {
    down: (event: MouseEvent) => void
    move: (event: MouseEvent) => void
    up: () => void
    cancel: () => void
  },
  zoomSpeed: () => number = () => 1,
  wheelZoom: () => boolean = () => false
) {
  let activeTouches: Touch[] = []
  let pinchStartDist = 0
  let pinchStartZoom = 0
  let pinchMidX = 0
  let pinchMidY = 0
  // A one-finger pan and its fling navigate as a wheel pan does, and a pinch as a wheel zoom
  // does, so a frame reuses what is drawn instead of drawing anew.
  const { navigate, scheduleSettle } = useNavigationSettle(editor)
  let panNavigating = false
  // Navigation settling disposes with this scope; a fling stopped then must not settle anew.
  let disposed = false
  /** Where and when the other finger of a pinch lifted, leaving one down; none in a plain pan. */
  let pinchEnd: PanSample | null = null
  function navigatePan() {
    panNavigating = true
    navigate('pan', performance.now())
  }
  function settlePan() {
    if (!panNavigating || disposed) return
    panNavigating = false
    scheduleSettle()
  }
  const momentum = createPanMomentum(
    (dx, dy) => {
      navigatePan()
      editor.pan(dx, dy)
    },
    { onEnd: settlePan }
  )

  function touchDist(a: Touch, b: Touch) {
    return Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY)
  }

  let touchAsMouse = false

  function syntheticMouse(type: string, t: Touch): MouseEvent {
    return new MouseEvent(type, {
      clientX: t.clientX,
      clientY: t.clientY,
      screenX: t.screenX,
      screenY: t.screenY,
      button: 0,
      buttons: 1,
      bubbles: true
    })
  }

  function onTouchStart(e: TouchEvent) {
    e.preventDefault()
    momentum.stop()
    momentum.reset()
    activeTouches = Array.from(e.touches)
    const canvas = canvasRef.value
    if (!canvas) return

    if (activeTouches.length === 2) {
      // A pan the second finger interrupts settles, in case the pinch never moves.
      settlePan()
      if (touchAsMouse) {
        pointer.up()
        touchAsMouse = false
      }
      drag.value = null
      const [a, b] = activeTouches
      pinchStartDist = touchDist(a, b)
      pinchStartZoom = editor.state.zoom
      const rect = canvas.getBoundingClientRect()
      pinchMidX = (a.clientX + b.clientX) / 2 - rect.left
      pinchMidY = (a.clientY + b.clientY) / 2 - rect.top
    } else if (activeTouches.length === 1) {
      const t = activeTouches[0]
      const tool = editor.state.activeTool
      if (tool === 'HAND') {
        touchAsMouse = false
        drag.value = {
          type: 'pan',
          startScreenX: t.clientX,
          startScreenY: t.clientY,
          startPanX: editor.state.panX,
          startPanY: editor.state.panY
        }
        momentum.track(t.clientX, t.clientY, e.timeStamp)
      } else {
        touchAsMouse = true
        pointer.down(syntheticMouse('mousedown', t))
      }
    }
  }

  function onTouchMove(e: TouchEvent) {
    e.preventDefault()
    activeTouches = Array.from(e.touches)
    const canvas = canvasRef.value
    if (!canvas) return

    if (activeTouches.length === 2) {
      const [a, b] = activeTouches
      const rect = canvas.getBoundingClientRect()
      const newMidX = (a.clientX + b.clientX) / 2 - rect.left
      const newMidY = (a.clientY + b.clientY) / 2 - rect.top

      editor.setHoveredNode(null)
      const newDist = touchDist(a, b)
      if (pinchStartDist > 0) {
        const scale = newDist / pinchStartDist
        const newZoom = pinchStartZoom * scale
        const panDx = newMidX - pinchMidX
        const panDy = newMidY - pinchMidY

        navigate('zoom', performance.now())
        editor.setZoomAroundPoint(newZoom, pinchMidX, pinchMidY)
        editor.pan(panDx, panDy)
        scheduleSettle()
      }

      pinchMidX = newMidX
      pinchMidY = newMidY
      editor.requestRepaint()
    } else if (activeTouches.length === 1) {
      const t = activeTouches[0]
      if (touchAsMouse) {
        pointer.move(syntheticMouse('mousemove', t))
      } else if (drag.value?.type === 'pan') {
        const d = drag.value
        editor.state.panX = d.startPanX + (t.clientX - d.startScreenX)
        editor.state.panY = d.startPanY + (t.clientY - d.startScreenY)
        navigatePan()
        momentum.track(t.clientX, t.clientY, e.timeStamp)
        editor.requestRepaint()
      }
    }
  }

  function onTouchEnd(e: TouchEvent) {
    e.preventDefault()
    activeTouches = Array.from(e.touches)

    if (activeTouches.length === 0) {
      if (touchAsMouse) {
        pointer.up()
        touchAsMouse = false
      } else {
        const lifted = e.changedTouches[0]
        const deliberate =
          !pinchEnd ||
          !lifted ||
          pannedAfterPinch(pinchEnd, { x: lifted.clientX, y: lifted.clientY, time: e.timeStamp })
        const flinging =
          deliberate &&
          e.type === 'touchend' &&
          drag.value?.type === 'pan' &&
          momentum.release(e.timeStamp)
        if (!flinging) settlePan()
        drag.value = null
      }
      pinchEnd = null
      pinchStartDist = 0
    } else if (activeTouches.length === 1) {
      const t = activeTouches[0]
      if (!touchAsMouse) {
        drag.value = {
          type: 'pan',
          startScreenX: t.clientX,
          startScreenY: t.clientY,
          startPanX: editor.state.panX,
          startPanY: editor.state.panY
        }
        momentum.reset()
        momentum.track(t.clientX, t.clientY, e.timeStamp)
        if (pinchStartDist > 0) pinchEnd = { x: t.clientX, y: t.clientY, time: e.timeStamp }
      }
      pinchStartDist = 0
    }
  }

  function onTouchCancel(event: TouchEvent) {
    if (touchAsMouse) {
      touchAsMouse = false
      pointer.cancel()
    }
    onTouchEnd(event)
  }

  setupWheelPanZoom(canvasRef, editor, zoomSpeed, wheelZoom)
  useEventListener(canvasRef, 'touchstart', onTouchStart, { passive: false })
  useEventListener(canvasRef, 'touchmove', onTouchMove, { passive: false })
  useEventListener(canvasRef, 'touchend', onTouchEnd, { passive: false })
  useEventListener(canvasRef, 'touchcancel', onTouchCancel, { passive: false })

  // WebKit on iOS reports a two-finger pinch as gesture events as well as touches; the touch pinch
  // above already zooms and pans, so a second zoom from the gesture would fight it.
  setupGestureZoom(canvasRef, editor, zoomSpeed, () => activeTouches.length >= 2)
  tryOnScopeDispose(() => {
    disposed = true
    momentum.stop()
  })
}
