import type { Effect, SceneNode } from '@open-pencil/scene-graph'
import {
  createShaderEffect,
  createShaderPaint,
  shaderOfEffect,
  shaderOfPaint,
  withShaderPaints,
  type ShaderPaint,
  type ShaderPreset
} from '@open-pencil/scene-graph/shaders'
import { listBindingsAfterEdit } from '@open-pencil/scene-graph/variables'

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
      pluginData: withShaderPaints(node, [...fills, ...strokes], [shader], node.effects)
    })
  }

  function setNodeShaderEffect(nodeId: string, index: number, preset: ShaderPreset): void {
    const node = ctx.graph.getNode(nodeId)
    const previous = node?.effects.at(index)
    if (!node || !previous) return
    const existing = shaderOfEffect(node, previous)
    const { effect, shader } = existing
      ? { effect: previous, shader: { image: existing.image, preset: structuredClone(preset) } }
      : createShaderEffect(preset)
    const effects = node.effects.map((item, at) =>
      at === index ? { ...effect, visible: previous.visible } : item
    )
    nodes.updateNodeWithUndo(nodeId, {
      effects,
      pluginData: withShaderPaints(node, [...node.fills, ...node.strokes], [shader], effects)
    })
  }

  /**
   * Gives `node` one Shader effect per preset of `presets`, in order: its own Shader effects take
   * them in place, keeping their images and whether they show, a preset more is added at the end,
   * and a Shader effect more is removed with the variables bound to it; the variables of the
   * effects after it move with them. Figma's shader effects and every other effect stay.
   */
  function setNodeShaderEffects(nodeId: string, presets: readonly ShaderPreset[]): void {
    const node = ctx.graph.getNode(nodeId)
    if (!node) return
    const shaders: ShaderPaint[] = []
    const kept: (Effect & { from: number | null })[] = []
    let next = 0
    node.effects.forEach((effect, from) => {
      const existing = shaderOfEffect(node, effect)
      if (!existing) {
        kept.push({ ...effect, from })
        return
      }
      const preset = presets.at(next++)
      if (!preset) return
      shaders.push({ image: existing.image, preset: structuredClone(preset) })
      kept.push({ ...effect, from })
    })
    // A shader more comes after the last one, shown or hidden as it is: a preset of several
    // shaders split from one hidden effect stays hidden.
    const visible = node.effects.findLast((effect) => shaderOfEffect(node, effect))?.visible ?? true
    for (const preset of presets.slice(next)) {
      const { effect, shader } = createShaderEffect(preset)
      shaders.push(shader)
      kept.push({ ...effect, visible, from: null })
    }
    const sources = kept.map(({ from }) => from)
    const effects = kept.map(({ from: _from, ...effect }) => effect)
    nodes.updateNodeWithUndo(nodeId, {
      effects,
      boundVariables: listBindingsAfterEdit(node.boundVariables, 'effects', sources),
      variableBindingScales: listBindingsAfterEdit(node.variableBindingScales, 'effects', sources),
      pluginData: withShaderPaints(node, [...node.fills, ...node.strokes], shaders, effects)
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

  /**
   * Makes effect `index` on each of `nodeIds` draw its layer through `preset`, as one undo step: a
   * Shader effect keeps its image and takes the new preset, any other effect becomes a new one. A
   * layer draws through each of its Shader effects in turn. Frames are drawn once the edit settles.
   */
  function setShaderEffect(nodeIds: readonly string[], index: number, preset: ShaderPreset): void {
    ctx.undo.beginBatch('Set shader effect')
    try {
      for (const id of nodeIds) setNodeShaderEffect(id, index, preset)
    } finally {
      ctx.undo.commitBatch()
    }
  }

  /**
   * Gives each of `nodeIds` one Shader effect per preset of `presets`, in order, as one undo step
   * (`setNodeShaderEffects`), as a preset of several shaders splits into the effects it chains.
   */
  function setShaderEffects(nodeIds: readonly string[], presets: readonly ShaderPreset[]): void {
    ctx.undo.beginBatch('Set shader effects')
    try {
      for (const id of nodeIds) setNodeShaderEffects(id, presets)
    } finally {
      ctx.undo.commitBatch()
    }
  }

  return { setShaderPaint, setShaderEffect, setShaderEffects }
}
