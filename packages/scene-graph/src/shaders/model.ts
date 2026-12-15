import { TRANSPARENT } from '../constants'
import {
  createStillPaint,
  isStillFrameCurrent,
  readStillPaints,
  stillContentKey,
  stillFramePaint,
  stillPaintOf,
  withStillPaints
} from '../paints/stills'
import { OPEN_PENCIL_PLUGIN_DATA } from '../plugin-data/fields'
import type { Effect, Fill, SceneNode } from '../types'
import type { ShaderPaint, ShaderPreset } from './schema'

/** What shader paints and effects read of a node. */
type ShaderNode = Pick<SceneNode, 'fills' | 'strokes' | 'effects' | 'pluginData'>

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

/** The shader a Shader effect of `node` draws through, null for any other effect. */
export function shaderOfEffect(
  node: Pick<SceneNode, 'pluginData'>,
  effect: Effect
): ShaderPaint | null {
  const image = effect.type === 'SHADER' ? effect.shader?.image : undefined
  if (!image) return null
  return readShaderPaints(node).find((shader) => shader.image === image) ?? null
}

/** Whether `effect` is a Figma shader effect, which OpenPencil keeps for Figma and draws none of. */
export function isFigmaShaderEffect(effect: Effect): boolean {
  return (
    effect.type === 'SHADER' &&
    (effect.customEffectId !== undefined || effect.customEffectAssetRef !== undefined)
  )
}

/**
 * The frame of `node`'s Shader effects as an image fill of its box, which the renderer draws in
 * place of the layer: the frame of its last visible one, which holds what they all draw
 * (`shaderEffectChain`). Null without one.
 */
export function shaderEffectFrame(node: Pick<SceneNode, 'effects'>): Fill | null {
  const effect = node.effects.findLast(
    (item) => item.type === 'SHADER' && item.visible && item.shader
  )
  return effect?.shader ? stillFramePaint(effect.shader.image) : null
}

/**
 * What `node`'s visible Shader effects draw it through, in order, each taking in what the one
 * before drew, as Figma runs a layer's shader effects: their shaders' components one after
 * another, and the entry of the last one, whose image holds the frame. Null without one.
 */
export function shaderEffectChain(
  node: Pick<SceneNode, 'effects' | 'pluginData'>
): { shader: ShaderPaint; preset: ShaderPreset } | null {
  const shaders = node.effects.flatMap((effect) => {
    const shader = effect.visible ? shaderOfEffect(node, effect) : null
    return shader ? [shader] : []
  })
  const last = shaders.at(-1)
  if (!last) return null
  return {
    shader: last,
    preset: { components: shaders.flatMap((shader) => shader.preset.components) }
  }
}

/**
 * The effects a Shader effect takes in with the layer: those drawn over its content, which its
 * frame then holds.
 */
export const SHADER_EFFECT_INPUT: ReadonlySet<Effect['type']> = new Set([
  'INNER_SHADOW',
  'NOISE',
  'TEXTURE'
])

/**
 * The effects drawn around a Shader effect's frame as around the layer: the shadows, background
 * blur, and glass refraction behind it, and a layer blur over it. Every other effect but Shader is
 * taken in (`SHADER_EFFECT_INPUT`).
 */
export const AROUND_SHADER_FRAME: ReadonlySet<Effect['type']> = new Set([
  'DROP_SHADOW',
  'BACKGROUND_BLUR',
  'GLASS',
  'LAYER_BLUR',
  'FOREGROUND_BLUR'
])

/** The frames `effects` draw through shaders, by image. */
export function shaderEffectImages(effects: readonly Effect[]): string[] {
  return effects.flatMap((effect) =>
    effect.type === 'SHADER' && effect.shader ? [effect.shader.image] : []
  )
}

/** Whether any paint of `node` draws a shader. */
export function hasShaderPaint(node: ShaderNode): boolean {
  return [...node.fills, ...node.strokes].some((paint) => shaderOfPaint(node, paint) !== null)
}

/** Whether a Shader effect of `node` draws through a shader. */
export function hasShaderEffect(node: Pick<SceneNode, 'effects' | 'pluginData'>): boolean {
  return node.effects.some((effect) => effect.visible && shaderOfEffect(node, effect) !== null)
}

/**
 * The node's plugin data with `shaders` set by their image, keeping only shaders a fill or
 * stroke of `paints`, or a Shader effect of `effects`, still shows, so removing or replacing a
 * paint or effect leaves no entry behind.
 */
export function withShaderPaints(
  node: Pick<SceneNode, 'pluginData'>,
  paints: readonly Fill[],
  shaders: readonly ShaderPaint[] = [],
  effects: readonly Effect[] = []
): SceneNode['pluginData'] {
  return withStillPaints(
    node,
    paints,
    OPEN_PENCIL_PLUGIN_DATA.shader,
    shaders,
    shaderEffectImages(effects)
  )
}

/** A new paint that draws `preset`, and the shader entry it shows (`createStillPaint`). */
export function createShaderPaint(preset: ShaderPreset): {
  paint: Fill
  shader: ShaderPaint
} {
  const { paint, image } = createStillPaint()
  return { paint, shader: { image, preset: structuredClone(preset) } }
}

/**
 * A new Shader effect that draws its layer through `preset`, and the shader entry it shows, whose
 * image names a frame not yet drawn, as a new shader paint's does.
 */
export function createShaderEffect(preset: ShaderPreset): {
  effect: Effect
  shader: ShaderPaint
} {
  const { image } = createStillPaint()
  return {
    effect: {
      type: 'SHADER',
      color: TRANSPARENT,
      offset: { x: 0, y: 0 },
      radius: 0,
      spread: 0,
      visible: true,
      shader: { image }
    },
    shader: { image, preset: structuredClone(preset) }
  }
}

/** Whether a shader's frame was rendered for its preset at the size `node` has now. */
export function isShaderFrameCurrent(
  shader: ShaderPaint,
  size: { width: number; height: number }
): boolean {
  const { frame } = shader
  return isStillFrameCurrent(
    frame && { ...frame, key: frame.preset },
    stillContentKey(shader.preset),
    size
  )
}
