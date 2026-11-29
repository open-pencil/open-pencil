import type { Effect, SceneGraph, SceneNode } from '@open-pencil/scene-graph'
import { TRANSPARENT } from '@open-pencil/scene-graph/constants'
import { OPEN_PENCIL_PLUGIN_DATA, readPluginData } from '@open-pencil/scene-graph/plugin-data'
import { readShaderPaints, withShaderPaints } from '@open-pencil/scene-graph/shaders'

/** A Shader effect drawing its layer through the entry of `image`. */
function shaderEffect(image: string, visible: boolean): Effect {
  return {
    type: 'SHADER',
    color: { ...TRANSPARENT },
    offset: { x: 0, y: 0 },
    radius: 0,
    spread: 0,
    visible,
    shader: { image }
  }
}

/**
 * Puts back the Shader effects a `.fig` written for Figma held as frames standing in for their
 * layers (`shaderEffectFrameRecord`): each layer takes its effect back at its place and its own
 * opacity, and the frames standing in for them are removed.
 */
export function restoreBakedShaderEffects(graph: SceneGraph, nodes: readonly SceneNode[]): void {
  for (const node of nodes) {
    const shaders = readShaderPaints(node)
    const baked = shaders.flatMap((shader) => (shader.baked ? [{ shader, ...shader.baked }] : []))
    if (baked.length === 0) continue
    const effects = [...node.effects]
    for (const { shader, index, visible } of baked.sort((a, b) => a.index - b.index))
      effects.splice(Math.min(index, effects.length), 0, shaderEffect(shader.image, visible))
    const restored = shaders.map(({ baked: _baked, ...shader }) => shader)
    graph.updateNode(node.id, {
      effects,
      opacity: baked[0].opacity,
      pluginData: withShaderPaints(node, [...node.fills, ...node.strokes], restored, effects)
    })
  }
  for (const node of nodes) {
    if (readPluginData(node.pluginData, OPEN_PENCIL_PLUGIN_DATA.shaderFrame) !== undefined)
      graph.deleteNode(node.id)
  }
}
