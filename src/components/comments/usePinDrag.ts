import { ref } from 'vue'

import type { Vector } from '@open-pencil/scene-graph/primitives'

/** How far, in screen pixels, a press moves before it drags the pin instead of clicking it. */
const PIN_DRAG_THRESHOLD = 3

interface PinDrag {
  id: string
  startX: number
  startY: number
  origin: Vector
  at: Vector
  moved: boolean
}

/**
 * Dragging comment pins, as in Figma: a press that moves a few pixels drags the pin in canvas
 * units, and dropping it calls `onDrop`; a shorter press is a click, which calls `onClick`.
 */
export function usePinDrag(options: {
  zoom: () => number
  onDrop: (threadId: string, at: Vector) => void
  onClick: (threadId: string) => void
}) {
  const drag = ref<PinDrag | null>(null)
  // Ignore a pointer click after a drag, even if capture was lost. Keyboard clicks still work.
  let suppressClick = false

  function start(event: PointerEvent, threadId: string, origin: Vector) {
    if (event.button !== 0 || !(event.currentTarget instanceof HTMLElement)) return
    event.currentTarget.setPointerCapture(event.pointerId)
    suppressClick = false
    drag.value = {
      id: threadId,
      startX: event.clientX,
      startY: event.clientY,
      origin,
      at: origin,
      moved: false
    }
  }

  function move(event: PointerEvent) {
    const current = drag.value
    if (!current) return
    const dx = event.clientX - current.startX
    const dy = event.clientY - current.startY
    if (!current.moved && Math.hypot(dx, dy) < PIN_DRAG_THRESHOLD) return
    const zoom = options.zoom()
    current.moved = true
    current.at = { x: current.origin.x + dx / zoom, y: current.origin.y + dy / zoom }
  }

  function end(event: PointerEvent) {
    const current = drag.value
    drag.value = null
    if (!current?.moved) return
    suppressClick = true
    if (event.type === 'pointerup') options.onDrop(current.id, current.at)
  }

  function click(event: MouseEvent, threadId: string) {
    if (suppressClick && event.detail > 0) return
    options.onClick(threadId)
  }

  /** Where a pin being dragged is now, or null when it is not the one moving. */
  function draggedTo(threadId: string): Vector | null {
    const current = drag.value
    return current?.id === threadId && current.moved ? current.at : null
  }

  /** Whether a press on this pin is under way, moved or not yet. */
  function pressed(threadId: string): boolean {
    return drag.value?.id === threadId
  }

  return { start, move, end, click, draggedTo, pressed }
}
