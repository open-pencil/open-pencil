import {
  editedShader,
  shaderHandleAt,
  shaderHandleLayout,
  withShaderHandleAt,
  type Editor
} from '@open-pencil/core'
import { createSceneGeometry } from '@open-pencil/core/geometry'
import { withShaderPaints } from '@open-pencil/scene-graph/shaders'

import type { DragShaderHandle, DragState } from '#vue/shared/input/types'

/**
 * Starts dragging a handle of the shader component whose settings are open, if one is under the
 * pointer: the prop it stands for follows the pointer, and each drag is one undo step. The
 * shader's frame is drawn again once the drag settles.
 */
export function tryStartShaderDrag(
  editor: Editor,
  sx: number,
  sy: number,
  setDrag: (drag: DragState) => void
): boolean {
  const edit = editor.state.shaderEdit
  if (!edit || !editedShader(editor.graph, edit)) return false
  const pressed = shaderHandleAt(shaderHandleLayout(editor.graph, edit, editor.state), {
    x: sx,
    y: sy
  })
  if (!pressed) return false
  const handle = pressed
  const preview = editor.beginNodePreview('Edit shader')

  function update(screenX: number, screenY: number) {
    // Read again on each move, so a write to the shader during the drag, such as its frame being
    // stored, is kept rather than overwritten with the shader as the drag found it.
    const latest = editedShader(editor.graph, edit)
    if (!latest || !edit) return
    const { node, shader, component } = latest
    const local = createSceneGeometry(editor.graph).screenToLocal(
      node,
      { x: screenX, y: screenY },
      editor.state
    )
    if (!local) return
    const moved = withShaderHandleAt(component, handle, local, node)
    const preset = {
      ...shader.preset,
      components: shader.preset.components.map((item, at) => (at === edit.component ? moved : item))
    }
    preview.update(node.id, {
      pluginData: withShaderPaints(
        node,
        [...node.fills, ...node.strokes],
        [{ ...shader, preset }],
        node.effects
      )
    })
  }

  const drag: DragShaderHandle = {
    type: 'shader-handle',
    update,
    commit: () => preview.commit(),
    cancel: () => preview.cancel()
  }
  setDrag(drag)
  return true
}
