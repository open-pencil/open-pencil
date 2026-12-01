import type { SceneNode } from '@open-pencil/scene-graph'
import {
  createShaderPaint,
  shaderOfPaint,
  withShaderPaints,
  type ShaderPreset
} from '@open-pencil/scene-graph/shaders'

import { withStillPaintAt, type PaintList } from '#core/editor/paints/still'
import type { EditorContext } from '#core/editor/types'

/** Which of a layer's paint lists a shader is set in. */
export type ShaderPaintList = PaintList

interface NodeActions {
  updateNodeWithUndo(id: string, changes: Partial<SceneNode>, label?: string): void
}

/**
 * Shader paint commands. A shader paint is an image paint of the shader's frame plus the preset
 * in plugin data, so each command records both together, as one undo step.
 */
export function createShaderActions(ctx: EditorContext, nodes: NodeActions) {
  function setNodeShader(
    nodeId: string,
    list: ShaderPaintList,
    index: number,
    preset: ShaderPreset
  ): void {
    const node = ctx.graph.getNode(nodeId)
    const previous = node?.[list].at(index)
    if (!node || !previous) return
    const existing = shaderOfPaint(node, previous)
    const { paint, shader } = existing
      ? { paint: previous, shader: { image: existing.image, preset: structuredClone(preset) } }
      : createShaderPaint(preset)
    const { fills, strokes } = withStillPaintAt(node, list, index, paint)
    nodes.updateNodeWithUndo(nodeId, {
      [list]: list === 'fills' ? fills : strokes,
      pluginData: withShaderPaints(node, [...fills, ...strokes], [shader])
    })
  }

  /**
   * Makes paint `index` of `list` on each of `nodeIds` draw `preset`, as one undo step: a shader
   * paint keeps its image and takes the new preset, any other paint becomes a new shader paint.
   * Frames are drawn once the edit settles.
   */
  function setShaderPaint(
    nodeIds: readonly string[],
    list: ShaderPaintList,
    index: number,
    preset: ShaderPreset
  ): void {
    ctx.undo.beginBatch('Set shader')
    try {
      for (const id of nodeIds) setNodeShader(id, list, index, preset)
    } finally {
      ctx.undo.commitBatch()
    }
  }

  return { setShaderPaint }
}
