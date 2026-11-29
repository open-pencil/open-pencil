import type { ColorProfile, Effect, SceneNode } from '@open-pencil/scene-graph'
import { TRANSPARENT } from '@open-pencil/scene-graph/constants'
import { parseCSSShadows } from '@open-pencil/scene-graph/css'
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

import { isShaderEffectValue } from '../helpers/effects'

function isEffect(value: unknown): value is Effect {
  return (
    value !== null &&
    typeof value === 'object' &&
    'type' in value &&
    'radius' in value &&
    'visible' in value
  )
}

/** `effects` takes structured effects; `shadow` appends its shadows and `blur` a layer blur. */
export function applyEffectOverrides(
  props: Record<string, unknown>,
  o: Partial<SceneNode>,
  profile: ColorProfile
): void {
  if (Array.isArray(props.effects)) {
    const shaders: ShaderPaint[] = []
    const effects = props.effects.filter(isEffect).map((value) => {
      if (!isShaderEffectValue(value)) return structuredClone(value)
      // A Shader effect's preset goes into the layer's plugin data, where its frame's entry is.
      const { shaderPreset, ...effect } = value
      if (effect.shader) shaders.push({ image: effect.shader.image, preset: shaderPreset })
      return structuredClone(effect)
    })
    if (effects.length > 0) o.effects = effects
    if (shaders.length > 0) o.pluginData = withLayerShaders(o, shaders)
  }

  // A CSS shadow list, as `box-shadow` takes it.
  const shadows = typeof props.shadow === 'string' ? parseCSSShadows(props.shadow, profile) : []
  if (shadows.length > 0) o.effects = [...(o.effects ?? []), ...shadows]

  if (typeof props.blur === 'number') {
    o.effects = [
      ...(o.effects ?? []),
      {
        type: 'LAYER_BLUR',
        radius: props.blur,
        visible: true,
        color: { ...TRANSPARENT },
        offset: { x: 0, y: 0 },
        spread: 0
      }
    ]
  }
}
