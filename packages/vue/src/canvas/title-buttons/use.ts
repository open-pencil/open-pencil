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

  /** Whether a layer's title shows its hover buttons now: it is selected, hovered, or held. */
  function showsHoverButtons(nodeId: string) {
    const { hoveredNodeId, hoveredTitleRow, selectedIds } = editor.state
    if (hoveredTitleRow === nodeId || hoveredNodeId === nodeId || selectedIds.has(nodeId))
      return true
    return !!hoveredNodeId && editor.graph.isDescendant(hoveredNodeId, nodeId)
  }

  function hover(button: PlacedTitleButton | null) {
    // This canvas's own, always: split canvases share the editor's state but not this.
    hovered.value = button
    const before = editor.state.hoveredTitleButton
    if (before?.nodeId === button?.nodeId && before?.button === button?.button) return
    editor.state.hoveredTitleButton = button && { nodeId: button.nodeId, button: button.button }
    editor.requestRepaint()
  }

  function onMouseMove(event: MouseEvent) {
    const idle = event.buttons === 0
    hover(idle ? buttonAt(event) : null)
    // The strip keeps buttons shown that the frame already shows, on the way from the frame to
    // them, without taking the move, which the canvas still hovers by. A layer beneath it shows
    // none: the strip reveals nothing by itself.
    const under = (idle && rowAt(event)?.nodeId) || null
    const row = under && showsHoverButtons(under) ? under : null
    if (editor.state.hoveredTitleRow !== row) {
      editor.state.hoveredTitleRow = row
      editor.requestRepaint()
    }
    if (!hovered.value) return
    editor.setHoveredNode(hovered.value.nodeId)
    // The Hand and Zoom tools keep their own cursor, which the canvas sets as the pointer moves.
    const tool = editor.state.activeTool
    if (tool !== 'HAND' && tool !== 'ZOOM') event.stopImmediatePropagation()
  }

  function onMouseDown(event: MouseEvent) {
    // A held Space or Z drags the view, wherever it starts.
    const tool = editor.state.activeTool
    if (event.button !== 0 || tool === 'HAND' || tool === 'ZOOM') return
    const button = buttonAt(event)
    if (!button) return
    event.preventDefault()
    event.stopImmediatePropagation()
    // The canvas takes focus as a press on it would, so its keys work after.
    canvasRef.value?.focus()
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
  useEventListener(canvasRef, 'mouseleave', () => {
    hover(null)
    if (editor.state.hoveredTitleRow === null) return
    editor.state.hoveredTitleRow = null
    editor.requestRepaint()
  })
  const stopViewport = editor.onEditorEvent('viewport:changed', () => hover(null))
  onScopeDispose(stopViewport)

  return {
    hovered,
    // The Hand and Zoom tools show their own cursor over the buttons too.
    cursor: computed(() =>
      hovered.value && editor.state.activeTool !== 'HAND' && editor.state.activeTool !== 'ZOOM'
        ? 'pointer'
        : null
    )
  }
}
