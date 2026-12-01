import { pick } from 'es-toolkit'

import type { SceneNode, Stroke } from '@open-pencil/scene-graph'
import {
  createShaderEffect,
  createShaderPaint,
  isFigmaShaderEffect,
  shaderOfEffect,
  shaderOfPaint,
  withShaderPaints,
  type ShaderPreset
} from '@open-pencil/scene-graph/shaders'

import type { EditorContext } from '#core/editor/types'

/** What a stroke has beyond its paint. */
const STROKE_FIELDS = [
  'weight',
  'align',
  'cap',
  'join',
  'dashPattern'
] as const satisfies readonly (keyof Stroke)[]

const replaceAt = <T>(items: readonly T[], index: number, item: T) =>
  items.map((existing, at) => (at === index ? item : existing))

/** Which of a layer's paint lists a shader is set in. */
export type ShaderPaintList = 'fills' | 'strokes'

const KEPT_PAINT_FIELDS = ['color', 'gradientStops', 'gradientTransform'] as const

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
    // Like an image paint, it keeps the colour or gradient it replaced, for switching back.
    const shown = {
      ...paint,
      ...pick(previous, KEPT_PAINT_FIELDS),
      opacity: previous.opacity,
      visible: previous.visible
    }
    const fills = list === 'fills' ? replaceAt(node.fills, index, shown) : node.fills
    // A stroke keeps its weight and geometry; only its paint changes.
    const strokes =
      list === 'strokes'
        ? node.strokes.map((item, at) =>
            at === index ? { ...pick(item, STROKE_FIELDS), ...shown } : item
          )
        : node.strokes
    nodes.updateNodeWithUndo(nodeId, {
      [list]: list === 'fills' ? fills : strokes,
      pluginData: withShaderPaints(node, [...fills, ...strokes], [shader], node.effects)
    })
  }

  function setNodeShaderEffect(nodeId: string, index: number, preset: ShaderPreset): void {
    const node = ctx.graph.getNode(nodeId)
    const previous = node?.effects.at(index)
    if (!node || !previous) return
    // A layer holds one Shader effect; one that has it in another row keeps it there.
    const elsewhere = node.effects.some(
      (effect, at) => at !== index && effect.type === 'SHADER' && !isFigmaShaderEffect(effect)
    )
    if (elsewhere) return
    const existing = shaderOfEffect(node, previous)
    const { effect, shader } = existing
      ? { effect: previous, shader: { image: existing.image, preset: structuredClone(preset) } }
      : createShaderEffect(preset)
    const effects = replaceAt(node.effects, index, { ...effect, visible: previous.visible })
    nodes.updateNodeWithUndo(nodeId, {
      effects,
      pluginData: withShaderPaints(node, [...node.fills, ...node.strokes], [shader], effects)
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
   * layer whose Shader effect is in another row is left as it is. Frames are drawn once the edit
   * settles.
   */
  function setShaderEffect(nodeIds: readonly string[], index: number, preset: ShaderPreset): void {
    ctx.undo.beginBatch('Set shader effect')
    try {
      for (const id of nodeIds) setNodeShaderEffect(id, index, preset)
    } finally {
      ctx.undo.commitBatch()
    }
  }

  return { setShaderPaint, setShaderEffect }
}
