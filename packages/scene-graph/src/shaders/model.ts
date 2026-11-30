import { sha1 } from '@noble/hashes/legacy.js'
import { bytesToHex, utf8ToBytes } from '@noble/hashes/utils.js'

import { randomHex } from '@open-pencil/std/random'

import { TRANSPARENT } from '../constants'
import { imagePaintHashes } from '../images'
import { readAllPluginData, withAllPluginData } from '../plugin-data/field'
import { OPEN_PENCIL_PLUGIN_DATA } from '../plugin-data/fields'
import type { Effect, Fill, SceneNode } from '../types'
import type { ShaderPaint, ShaderPreset } from './schema'

/** What shader paints and effects read of a node. */
type ShaderNode = Pick<SceneNode, 'fills' | 'strokes' | 'effects' | 'pluginData'>

/** Every shader a node's fills and strokes draw, whether or not a paint still shows it. */
export function readShaderPaints(node: Pick<SceneNode, 'pluginData'>): ShaderPaint[] {
  return readAllPluginData(node.pluginData, OPEN_PENCIL_PLUGIN_DATA.shader)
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
  if (paint.type !== 'IMAGE' || !paint.imageHash) return null
  return readShaderPaints(node).find((shader) => shader.image === paint.imageHash) ?? null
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
 * The frame of `node`'s first visible Shader effect as an image fill of its box, which the
 * renderer draws in place of the layer; null without one.
 */
export function shaderEffectFrame(node: Pick<SceneNode, 'effects'>): Fill | null {
  const effect = node.effects.find((item) => item.type === 'SHADER' && item.visible && item.shader)
  if (!effect?.shader) return null
  return {
    type: 'IMAGE',
    color: TRANSPARENT,
    opacity: 1,
    visible: true,
    imageHash: effect.shader.image,
    imageScaleMode: 'FILL'
  }
}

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
  const shown = new Set([...imagePaintHashes(paints), ...shaderEffectImages(effects)])
  const byImage = new Map(readShaderPaints(node).map((shader) => [shader.image, shader]))
  for (const shader of shaders) byImage.set(shader.image, shader)
  return withAllPluginData(
    node.pluginData,
    OPEN_PENCIL_PLUGIN_DATA.shader,
    [...byImage.values()].filter((shader) => shown.has(shader.image))
  )
}

/**
 * A new paint that draws `preset`, and the shader entry it shows. Its image names a frame not yet
 * rendered, unique to this paint, so no other paint's entry claims it until the frame is drawn.
 */
export function createShaderPaint(preset: ShaderPreset): {
  paint: Fill
  shader: ShaderPaint
} {
  const image = randomHex(20)
  return {
    paint: {
      type: 'IMAGE',
      color: TRANSPARENT,
      opacity: 1,
      visible: true,
      imageHash: image,
      imageScaleMode: 'FILL'
    },
    shader: { image, preset: structuredClone(preset) }
  }
}

/**
 * A new Shader effect that draws its layer through `preset`, and the shader entry it shows, whose
 * image names a frame not yet drawn, as a new shader paint's does.
 */
export function createShaderEffect(preset: ShaderPreset): {
  effect: Effect
  shader: ShaderPaint
} {
  const image = randomHex(20)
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

/** A short key that tells one preset from another, which a rendered frame records. */
export function shaderPresetKey(preset: ShaderPreset): string {
  return bytesToHex(sha1(utf8ToBytes(JSON.stringify(preset))))
}

/**
 * Whether a shader's frame was rendered for its preset at the size `node` has now, so undoing a
 * preset change after reopening the document does not keep a frame of the newer preset.
 */
export function isShaderFrameCurrent(
  shader: ShaderPaint,
  size: { width: number; height: number }
): boolean {
  const { frame } = shader
  return (
    frame !== undefined &&
    frame.preset === shaderPresetKey(shader.preset) &&
    Math.round(frame.width) === Math.round(size.width) &&
    Math.round(frame.height) === Math.round(size.height)
  )
}
