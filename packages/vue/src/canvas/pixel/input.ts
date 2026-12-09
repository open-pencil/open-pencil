import type { Editor, PixelStrokeMode } from '@open-pencil/core'

import type { DragState } from '#vue/shared/input/types'

/**
 * Starts a pencil or eraser stroke in a sprite, as Aseprite's do: Shift draws a line on from where
 * the last stroke ended, and Alt picks the color under the pointer instead.
 */
export function startPixelStroke(
  event: MouseEvent,
  cx: number,
  cy: number,
  mode: PixelStrokeMode,
  editor: Editor,
  setDrag: (drag: DragState) => void
) {
  if (event.button !== 0) return
  if (event.altKey) {
    editor.pixelPickColor(cx, cy)
    return
  }
  if (!editor.pixelStrokeBegin(cx, cy, mode, event.shiftKey)) return
  setDrag({
    type: 'pixel-stroke',
    move: (x, y) => editor.pixelStrokeTo(x, y),
    commit: () => editor.pixelStrokeEnd(),
    cancel: () => editor.pixelStrokeCancel()
  })
}

/** Fills the area of one color under the pointer, or picks its color with Alt. */
export function pressPixelFill(event: MouseEvent, cx: number, cy: number, editor: Editor) {
  if (event.button !== 0) return
  if (event.altKey) editor.pixelPickColor(cx, cy)
  else editor.pixelFill(cx, cy)
}

/** Shows the area a press would fill under the pointer; with Alt, which picks instead, none. */
export function hoverPixelFill(event: MouseEvent, cx: number, cy: number, editor: Editor) {
  if (event.altKey) editor.clearPixelFillPreview()
  else editor.pixelFillHover(cx, cy)
}
