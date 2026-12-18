import { useEventListener } from '@vueuse/core'
import { computed, onScopeDispose, shallowRef, type Ref } from 'vue'

import type { Editor } from '@open-pencil/core'
import type { PlacedTitleButton, PlacedTitleRow } from '@open-pencil/core/canvas'

export interface CanvasTitleButtonOptions {
  /** Title button under a point in canvas-element CSS pixels; `useCanvas()` returns one. */
  hitTest: (screenX: number, screenY: number) => PlacedTitleButton | null
  /** Title row under a point, whose buttons shown on hover stay while the pointer is on it. */
  hitTestRow?: (screenX: number, screenY: number) => PlacedTitleRow | null
  /** Called on a primary click on a button, after its layer is selected. */
  onActivate: (button: PlacedTitleButton) => void
  /** Called on a right-click on a button, in place of the canvas's own menu. */
  onContextMenu?: (button: PlacedTitleButton) => void
}

/**
 * Makes the buttons drawn at the right end of frame and component titles work: hovering one tints
 * it and lights up its layer, as the rest of its title row does to keep buttons shown on hover, and
 * a click selects the layer and runs it. Listeners run in the
 * capture phase so a click never starts a selection drag or a tool.
 */
export function useCanvasTitleButtons(
  canvasRef: Ref<HTMLCanvasElement | null>,
  editor: Editor,
  options: CanvasTitleButtonOptions
) {
  const hovered = shallowRef<PlacedTitleButton | null>(null)

  function pointOf(event: MouseEvent) {
    const rect = canvasRef.value?.getBoundingClientRect()
    return rect ? { x: event.clientX - rect.left, y: event.clientY - rect.top } : null
  }

  function buttonAt(event: MouseEvent) {
    const point = pointOf(event)
    return point ? options.hitTest(point.x, point.y) : null
  }

  /** The layer whose title row is under the pointer, between and beside its buttons. */
  function rowAt(event: MouseEvent) {
    const point = pointOf(event)
    return point ? (options.hitTestRow?.(point.x, point.y) ?? null) : null
  }

  function hover(button: PlacedTitleButton | null) {
    const before = editor.state.hoveredTitleButton
    if (before?.nodeId === button?.nodeId && before?.button === button?.button) return
    hovered.value = button
    editor.state.hoveredTitleButton = button && { nodeId: button.nodeId, button: button.button }
    editor.requestRepaint()
  }

  function onMouseMove(event: MouseEvent) {
    const idle = event.buttons === 0
    hover(idle ? buttonAt(event) : null)
    const nodeId = hovered.value?.nodeId ?? (idle ? rowAt(event)?.nodeId : undefined)
    if (!nodeId) return
    editor.setHoveredNode(nodeId)
    event.stopImmediatePropagation()
  }

  function onMouseDown(event: MouseEvent) {
    if (event.button !== 0) return
    const button = buttonAt(event)
    if (!button) return
    event.preventDefault()
    event.stopImmediatePropagation()
    editor.select([button.nodeId])
    options.onActivate(button)
  }

  function onContextMenu(event: MouseEvent) {
    const button = options.onContextMenu && buttonAt(event)
    if (!button) return
    event.preventDefault()
    event.stopPropagation()
    editor.select([button.nodeId])
    options.onContextMenu?.(button)
  }

  useEventListener(canvasRef, 'mousemove', onMouseMove, { capture: true })
  useEventListener(canvasRef, 'mousedown', onMouseDown, { capture: true })
  useEventListener(canvasRef, 'contextmenu', onContextMenu, { capture: true })
  useEventListener(canvasRef, 'mouseleave', () => hover(null))
  const stopViewport = editor.onEditorEvent('viewport:changed', () => hover(null))
  onScopeDispose(stopViewport)

  return { hovered, cursor: computed(() => (hovered.value ? 'pointer' : null)) }
}
