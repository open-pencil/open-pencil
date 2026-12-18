import { useEventListener } from '@vueuse/core'
import { computed, onScopeDispose, shallowRef, type Ref } from 'vue'

import type { Editor } from '@open-pencil/core'
import type { PlacedTitleButton } from '@open-pencil/core/canvas'

export interface CanvasTitleButtonOptions {
  /** Title button under a point in canvas-element CSS pixels; `useCanvas()` returns one. */
  hitTest: (screenX: number, screenY: number) => PlacedTitleButton | null
  /** Called on a primary click on a button, after its layer is selected. */
  onActivate: (button: PlacedTitleButton) => void
  /** Called on a right-click on a button, in place of the canvas's own menu. */
  onContextMenu?: (button: PlacedTitleButton) => void
}

/**
 * Makes the buttons drawn at the right end of frame and component titles work: hovering one tints
 * it and lights up its layer, and a click selects the layer and runs it. Listeners run in the
 * capture phase so a click never starts a selection drag or a tool.
 */
export function useCanvasTitleButtons(
  canvasRef: Ref<HTMLCanvasElement | null>,
  editor: Editor,
  options: CanvasTitleButtonOptions
) {
  const hovered = shallowRef<PlacedTitleButton | null>(null)

  function buttonAt(event: MouseEvent) {
    const canvas = canvasRef.value
    if (!canvas) return null
    const rect = canvas.getBoundingClientRect()
    return options.hitTest(event.clientX - rect.left, event.clientY - rect.top)
  }

  function hover(button: PlacedTitleButton | null) {
    const before = editor.state.hoveredTitleButton
    if (before?.nodeId === button?.nodeId && before?.button === button?.button) return
    hovered.value = button
    editor.state.hoveredTitleButton = button && { nodeId: button.nodeId, button: button.button }
    editor.requestRepaint()
  }

  function onMouseMove(event: MouseEvent) {
    hover(event.buttons === 0 ? buttonAt(event) : null)
    if (!hovered.value) return
    editor.setHoveredNode(hovered.value.nodeId)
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
