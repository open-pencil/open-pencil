import { resolveEditorProfile, type Editor } from '@open-pencil/core'

import { resolveQuickAddHover } from '#vue/shared/input/connector/quick-add'
import { resolveShapeHandleHover } from '#vue/shared/input/shape-handles'

/**
 * Shows the handles of the selected shape that the pointer at a screen point brings out, and which
 * one it is on; none without a pointer, or where layers may not change.
 */
export function hoverHandles(
  editor: Editor,
  pointer: { sx: number; sy: number } | null,
  altKey = false
) {
  const at = resolveEditorProfile(editor.state).layerEdits === 'all' ? pointer : null
  editor.setShapeHandleHover(at && resolveShapeHandleHover(editor, at.sx, at.sy, altKey))
  editor.setQuickAddHover(at && resolveQuickAddHover(editor, at.sx, at.sy))
}

/**
 * Keeps a pointer that stays where it is while the canvas moves under it on the canvas point now
 * below it, and the quick-add handles true to it. Returns whether it came onto a handle or left
 * one, so the cursor has to be worked out again.
 */
export function followCanvas(
  editor: Editor,
  pointer: { cx: number; cy: number; sx: number; sy: number } | null,
  altKey: boolean
): boolean {
  if (!pointer) return false
  const { x, y } = editor.screenToCanvas(pointer.sx, pointer.sy)
  pointer.cx = x
  pointer.cy = y
  const profile = resolveEditorProfile(editor.state)
  const hover = editor.state.quickAddHover
  // As a pointer move does: a canvas that only pans brings no handles out.
  if (profile.pointer === 'pan' || (!profile.quickAddHandles && !hover)) return false
  hoverHandles(editor, pointer, altKey)
  return Boolean(hover?.active) !== Boolean(editor.state.quickAddHover?.active)
}
