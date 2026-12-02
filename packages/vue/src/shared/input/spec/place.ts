import type { Editor } from '@open-pencil/core'

import { parentSpace } from '#vue/shared/input/draw'
import { findDrawParent } from '#vue/shared/input/drop-target'
import { gridRounding } from '#vue/shared/input/snap/resolve'

/**
 * Places a spec with its top-left at the press, and types into its title with all of it
 * selected, so typing names the spec; the tool goes back to moving, as after placing text.
 */
export function placeSpec(cx: number, cy: number, editor: Editor) {
  const parentId = findDrawParent(cx, cy, 'SPEC', editor)
  const snap = gridRounding(editor)
  const local = parentSpace(editor, parentId)(cx, cy)
  const { title } = editor.createSpec(parentId, { x: snap(local.x), y: snap(local.y) })
  editor.setTool('SELECT')
  if (!title) return
  editor.startTextEditing(title.id)
  if (editor.state.editingTextId !== title.id) return
  editor.textEditor?.selectAll()
  editor.textSelectionChanged()
}
