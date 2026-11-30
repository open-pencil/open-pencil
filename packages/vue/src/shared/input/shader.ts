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
  const edited = editedShader(editor.graph, edit)
  if (!edit || !edited) return false
  const pressed = shaderHandleAt(shaderHandleLayout(editor.graph, edit, editor.state), {
    x: sx,
    y: sy
  })
  if (!pressed) return false
  const handle = pressed
  const { node, shader } = edited
  const preview = editor.beginNodePreview('Edit shader')

  function update(screenX: number, screenY: number) {
    const current = editor.graph.getNode(node.id)
    if (!current || !edit) return
    const local = createSceneGeometry(editor.graph).screenToLocal(
      current,
      { x: screenX, y: screenY },
      editor.state
    )
    const component = shader.preset.components.at(edit.component)
    if (!local || !component) return
    const moved = withShaderHandleAt(component, handle, local, current)
    const preset = {
      ...shader.preset,
      components: shader.preset.components.map((item, at) => (at === edit.component ? moved : item))
    }
    preview.update(node.id, {
      pluginData: withShaderPaints(
        current,
        [...current.fills, ...current.strokes],
        [{ ...shader, preset }],
        current.effects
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
