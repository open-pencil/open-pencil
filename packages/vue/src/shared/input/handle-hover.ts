import type { Ref } from 'vue'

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
 * Keeps quick-add handles, and the cursor over them, true to a pointer that stays where it is
 * while the canvas moves under it.
 */
export function followQuickAddHandles(
  editor: Editor,
  pointer: { sx: number; sy: number } | null,
  altKey: boolean,
  cursor: Ref<string | null>
) {
  if (!resolveEditorProfile(editor.state).quickAddHandles) return
  const wasActive = editor.state.quickAddHover?.active
  hoverHandles(editor, pointer, altKey)
  if (editor.state.quickAddHover?.active) cursor.value = 'pointer'
  else if (wasActive) cursor.value = null
}
