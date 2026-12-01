import {
  editedShader,
  shaderHandleAgain,
  shaderHandleAt,
  shaderHandleLayout,
  shaderHandleProp,
  shaderHandles,
  withShaderHandleAt,
  type Editor
} from '@open-pencil/core'
import { createSceneGeometry } from '@open-pencil/core/geometry'
import type { SceneNode } from '@open-pencil/scene-graph'
import {
  withShaderPaints,
  type ShaderComponent,
  type ShaderPaint
} from '@open-pencil/scene-graph/shaders'

import type { DragShaderHandle, DragState } from '#vue/shared/input/types'

/** `node`'s plugin data with component `index` of `shader`'s preset as `component`. */
function withComponent(
  node: SceneNode,
  shader: ShaderPaint,
  index: number,
  component: ShaderComponent
): SceneNode['pluginData'] {
  const preset = {
    ...shader.preset,
    components: shader.preset.components.map((item, at) => (at === index ? component : item))
  }
  return withShaderPaints(
    node,
    [...node.fills, ...node.strokes],
    [{ ...shader, preset }],
    node.effects
  )
}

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
  const pressedShader = editedShader(editor.graph, edit)
  if (!edit || !pressedShader) return false
  const placed = shaderHandleAt(shaderHandleLayout(editor.graph, edit, editor.state), {
    x: sx,
    y: sy
  })
  if (!placed) return false
  const pressed = placed
  const handles = shaderHandles(editor.graph, edit)
  const prop = shaderHandleProp(pressed)
  // What the drag writes, which cancelling puts back while keeping any other change to the shader.
  const props = pressedShader.component.props ?? {}
  const before: unknown = Object.hasOwn(props, prop) ? structuredClone(props[prop]) : undefined
  const preview = editor.beginNodePreview('Edit shader')

  function update(screenX: number, screenY: number) {
    // Read again on each move, so a write to the shader during the drag, such as its frame being
    // stored, is kept rather than overwritten with the shader as the drag found it.
    const latest = editedShader(editor.graph, edit)
    if (!latest || !edit || preview.closed) return
    const { node, shader, component } = latest
    // A write during the drag may move the centre a handle turns around or take an earlier item
    // out of its list, which would leave the pressed index on another item; the drag then stops
    // where it got to.
    const handle = shaderHandleAgain(handles, pressed, shaderHandles(editor.graph, edit))
    if (!handle) {
      preview.commit()
      return
    }
    const local = createSceneGeometry(editor.graph).screenToLocal(
      node,
      { x: screenX, y: screenY },
      editor.state
    )
    if (!local) return
    const moved = withShaderHandleAt(component, handle, local, node)
    preview.update(node.id, { pluginData: withComponent(node, shader, edit.component, moved) })
  }

  function cancel() {
    const latest = editedShader(editor.graph, edit)
    preview.cancel()
    const restored = editedShader(editor.graph, edit)
    if (!latest || !restored || !edit) return
    const { [prop]: _dragged, ...others } = latest.component.props ?? {}
    const component = {
      ...latest.component,
      props: before === undefined ? others : { ...others, [prop]: before }
    }
    const pluginData = withComponent(latest.node, latest.shader, edit.component, component)
    // Other changes made during the drag stay, as they were made, outside the drag's undo step.
    if (JSON.stringify(pluginData) !== JSON.stringify(restored.node.pluginData))
      editor.graph.updateNode(restored.node.id, { pluginData })
  }

  const drag: DragShaderHandle = {
    type: 'shader-handle',
    update,
    commit: () => preview.commit(),
    cancel
  }
  setDrag(drag)
  return true
}
