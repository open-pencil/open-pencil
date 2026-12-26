import { resolveEditorProfile, type Editor } from '@open-pencil/core'

import { resolveQuickAddHover } from '#vue/shared/input/connector/quick-add'
import { editsPaintHandles } from '#vue/shared/input/handles/paint'
import { resolveShapeHandleHover } from '#vue/shared/input/handles/shape'

/**
 * Shows the handles of the selected shape that the pointer at a screen point brings out, and which
 * one it is on; none without a pointer, or where layers may not change.
 */
export function hoverHandles(
  editor: Editor,
  pointer: { sx: number; sy: number } | null,
  altKey = false
) {
  const at =
    resolveEditorProfile(editor.state).layerEdits === 'all' && !editsPaintHandles(editor)
      ? pointer
      : null
  editor.setShapeHandleHover(at && resolveShapeHandleHover(editor, at.sx, at.sy, altKey))
  editor.setQuickAddHover(at && resolveQuickAddHover(editor, at.sx, at.sy))
}

/**
 * Keeps a pointer that stays where it is while the canvas moves under it on the canvas point now
 * below it, and the quick-add handles true to it. Returns whether the cursor has to be worked out
 * again: what `cursor` was shown for may have moved away, or a handle come under the pointer.
 */
export function followCanvas(
  editor: Editor,
  pointer: { cx: number; cy: number; sx: number; sy: number } | null,
  altKey: boolean,
  cursor: string | null
): boolean {
  if (!pointer) return false
  const { x, y } = editor.screenToCanvas(pointer.sx, pointer.sy)
  pointer.cx = x
  pointer.cy = y
  const profile = resolveEditorProfile(editor.state)
  // As a pointer move does: a canvas that only pans brings no handles out.
  if (profile.pointer === 'pan') return false
  if (profile.quickAddHandles || editor.state.quickAddHover) hoverHandles(editor, pointer, altKey)
  return cursor !== null || editor.state.quickAddHover?.active === true
}
