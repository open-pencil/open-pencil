import type { Effect, SceneGraph, SceneNode } from '@open-pencil/scene-graph'
import { TRANSPARENT } from '@open-pencil/scene-graph/constants'
import { OPEN_PENCIL_PLUGIN_DATA, readPluginData } from '@open-pencil/scene-graph/plugin-data'
import { readShaderPaints, withShaderPaints } from '@open-pencil/scene-graph/shaders'
import { withEffectBindingsShifted } from '@open-pencil/scene-graph/variables'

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

/** The frames standing in for layers among `nodes`, by the image of the frame they show. */
function framesByImage(nodes: readonly SceneNode[]): Map<string, SceneNode> {
  const frames = new Map<string, SceneNode>()
  for (const node of nodes) {
    if (readPluginData(node.pluginData, OPEN_PENCIL_PLUGIN_DATA.shaderFrame) === undefined) continue
    const image = node.fills.find((fill) => fill.type === 'IMAGE')?.imageHash
    if (image) frames.set(image, node)
  }
  return frames
}

/**
 * Puts back the Shader effects a `.fig` written for Figma held as frames standing in for their
 * layers (`shaderEffectFrameRecord`): each layer takes its effect back at its place, with the
 * effects' variables after it one place later, and the opacity of the frame showing it, with any
 * variable the frame took, or without a frame its own opacity. The frames whose layers took their effects back are removed; one whose layer is gone
 * stays, as Figma shows it.
 */
export function restoreBakedShaderEffects(graph: SceneGraph, nodes: readonly SceneNode[]): void {
  const frames = framesByImage(nodes)
  const restoredFrames = new Set<string>()
  for (const node of nodes) {
    const shaders = readShaderPaints(node)
    const baked = shaders.flatMap((shader) => (shader.baked ? [{ shader, ...shader.baked }] : []))
    if (baked.length === 0) continue
    const effects = [...node.effects]
    let boundVariables = node.boundVariables
    for (const { shader, index, visible } of baked.sort((a, b) => a.index - b.index)) {
      const at = Math.min(index, effects.length)
      effects.splice(at, 0, shaderEffect(shader.image, visible))
      boundVariables = withEffectBindingsShifted(boundVariables, at)
    }
    const frame = baked
      .map(({ shader }) => frames.get(shader.image))
      .find((found) => found !== undefined)
    if (frame) restoredFrames.add(frame.id)
    const frameOpacity = frame?.boundVariables.opacity
    if (frameOpacity) boundVariables = { ...boundVariables, opacity: frameOpacity }
    // The frame shows the layer's opacity in Figma, where it may have been changed.
    const opacity = frame ? frame.opacity : baked[0].opacity
    const restored = shaders.map(({ baked: _baked, ...shader }) => shader)
    graph.updateNode(node.id, {
      effects,
      boundVariables,
      // An opacity a variable gives the layer was resolved as the file was read.
      ...(node.boundVariables.opacity ? {} : { opacity }),
      pluginData: withShaderPaints(node, [...node.fills, ...node.strokes], restored, effects)
    })
  }
  for (const id of restoredFrames) graph.deleteNode(id)
}
