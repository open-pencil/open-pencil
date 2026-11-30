import {
  createStillPaint,
  isStillFrameCurrent,
  readStillPaints,
  stillContentKey,
  stillPaintOf,
  withStillPaints
} from '../paints/stills'
import { OPEN_PENCIL_PLUGIN_DATA } from '../plugin-data/fields'
import type { Fill, SceneNode } from '../types'
import type { ShaderPaint, ShaderPreset } from './schema'

/** What shader paints read of a node. */
type ShaderNode = Pick<SceneNode, 'fills' | 'strokes' | 'pluginData'>

/** Every shader a node's fills and strokes draw, whether or not a paint still shows it. */
export function readShaderPaints(node: Pick<SceneNode, 'pluginData'>): ShaderPaint[] {
  return readStillPaints(node, OPEN_PENCIL_PLUGIN_DATA.shader)
}

/**
 * The shader a fill or stroke of `node` draws: an image paint whose image is a shader's frame.
 * Null for any other paint, including one whose image was replaced, which then draws as the
 * image it holds.
 */
export function shaderOfPaint(
  node: Pick<SceneNode, 'pluginData'>,
  paint: Fill
): ShaderPaint | null {
  return stillPaintOf(node, paint, OPEN_PENCIL_PLUGIN_DATA.shader)
}

/** Whether any paint of `node` draws a shader. */
export function hasShaderPaint(node: ShaderNode): boolean {
  return [...node.fills, ...node.strokes].some((paint) => shaderOfPaint(node, paint) !== null)
}

/**
 * The node's plugin data with `shaders` set by their image, keeping only shaders a fill or
 * stroke of `paints` still shows, so removing or replacing a paint leaves no entry behind.
 */
export function withShaderPaints(
  node: Pick<SceneNode, 'pluginData'>,
  paints: readonly Fill[],
  shaders: readonly ShaderPaint[] = []
): SceneNode['pluginData'] {
  return withStillPaints(node, paints, OPEN_PENCIL_PLUGIN_DATA.shader, shaders)
}

/** A new paint that draws `preset`, and the shader entry it shows (`createStillPaint`). */
export function createShaderPaint(preset: ShaderPreset): {
  paint: Fill
  shader: ShaderPaint
} {
  const { paint, image } = createStillPaint()
  return { paint, shader: { image, preset: structuredClone(preset) } }
}

/** A short key that tells one preset from another, which a rendered frame records. */
export function shaderPresetKey(preset: ShaderPreset): string {
  return stillContentKey(preset)
}

/** Whether a shader's frame was rendered for its preset at the size `node` has now. */
export function isShaderFrameCurrent(
  shader: ShaderPaint,
  size: { width: number; height: number }
): boolean {
  const { frame } = shader
  return isStillFrameCurrent(
    frame && { ...frame, key: frame.preset },
    shaderPresetKey(shader.preset),
    size
  )
}
