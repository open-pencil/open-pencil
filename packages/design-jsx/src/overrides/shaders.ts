import type { SceneNode } from '@open-pencil/scene-graph'
import { withShaderPaints, type ShaderPaint } from '@open-pencil/scene-graph/shaders'

/**
 * The layer's plugin data with `shaders` set, keeping the entries its fills, strokes, and Shader
 * effects show, whichever of them was set first.
 */
export function withLayerShaders(
  o: Partial<SceneNode>,
  shaders: readonly ShaderPaint[]
): SceneNode['pluginData'] {
  return withShaderPaints(
    { pluginData: o.pluginData ?? [] },
    [...(o.fills ?? []), ...(o.strokes ?? [])],
    shaders,
    o.effects ?? []
  )
}
