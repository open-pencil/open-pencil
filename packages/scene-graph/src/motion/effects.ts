import type { Color } from '../primitives'
import type { Effect } from '../types'
import type { EffectMotionField } from './fields'

/** How a track reads and writes one effect field, on the part of the effect that keeps it. */
interface EffectFieldAccess {
  get: (effect: Effect) => number | Color | undefined
  set: (effect: Effect, value: number | Color) => void
}

const number = (
  get: (effect: Effect) => number | undefined,
  set: (effect: Effect, value: number) => void
): EffectFieldAccess => ({
  get,
  set: (effect, value) => {
    if (typeof value === 'number') set(effect, value)
  }
})

const color = (
  get: (effect: Effect) => Color | undefined,
  set: (effect: Effect, value: Color) => void
): EffectFieldAccess => ({
  get: (effect) => {
    const value = get(effect)
    return value && { ...value }
  },
  set: (effect, value) => {
    if (typeof value === 'object') set(effect, { ...value })
  }
})

/**
 * Where each animated effect field lives on the scene graph's effect, by Figma's names: a glass
 * effect's lens (`refractionRadius` is its depth), a progressive blur's ramp, and a noise's grain,
 * as the `.fig` reader maps them. Figma's `splay` has no place here.
 */
const ACCESS: Partial<Record<EffectMotionField, EffectFieldAccess>> = {
  color: color(
    (effect) => effect.color,
    (effect, value) => (effect.color = value)
  ),
  offsetX: number(
    (effect) => effect.offset.x,
    (effect, value) => (effect.offset.x = value)
  ),
  offsetY: number(
    (effect) => effect.offset.y,
    (effect, value) => (effect.offset.y = value)
  ),
  radius: number(
    (effect) => effect.radius,
    (effect, value) => (effect.radius = value)
  ),
  spread: number(
    (effect) => effect.spread,
    (effect, value) => (effect.spread = value)
  ),
  refractionRadius: number(
    (effect) => effect.glass?.depth,
    (effect, value) => {
      if (effect.glass) effect.glass.depth = value
    }
  ),
  refractionIntensity: number(
    (effect) => effect.glass?.refraction,
    (effect, value) => {
      if (effect.glass) effect.glass.refraction = value
    }
  ),
  specularAngle: number(
    (effect) => effect.glass?.lightAngle,
    (effect, value) => {
      if (effect.glass) effect.glass.lightAngle = value
    }
  ),
  specularIntensity: number(
    (effect) => effect.glass?.lightIntensity,
    (effect, value) => {
      if (effect.glass) effect.glass.lightIntensity = value
    }
  ),
  chromaticAberration: number(
    (effect) => effect.glass?.dispersion,
    (effect, value) => {
      if (effect.glass) effect.glass.dispersion = value
    }
  ),
  startRadius: number(
    (effect) => effect.progressive?.startRadius,
    (effect, value) => {
      if (effect.progressive) effect.progressive.startRadius = value
    }
  ),
  startOffsetX: number(
    (effect) => effect.progressive?.startOffset.x,
    (effect, value) => {
      if (effect.progressive) effect.progressive.startOffset.x = value
    }
  ),
  startOffsetY: number(
    (effect) => effect.progressive?.startOffset.y,
    (effect, value) => {
      if (effect.progressive) effect.progressive.startOffset.y = value
    }
  ),
  endOffsetX: number(
    (effect) => effect.progressive?.endOffset.x,
    (effect, value) => {
      if (effect.progressive) effect.progressive.endOffset.x = value
    }
  ),
  endOffsetY: number(
    (effect) => effect.progressive?.endOffset.y,
    (effect, value) => {
      if (effect.progressive) effect.progressive.endOffset.y = value
    }
  ),
  noiseSizeX: number(
    (effect) => (effect.noise ?? effect.texture)?.noiseSize.x,
    (effect, value) => {
      const grain = effect.noise ?? effect.texture
      if (grain) grain.noiseSize.x = value
    }
  ),
  noiseSizeY: number(
    (effect) => (effect.noise ?? effect.texture)?.noiseSize.y,
    (effect, value) => {
      const grain = effect.noise ?? effect.texture
      if (grain) grain.noiseSize.y = value
    }
  ),
  density: number(
    (effect) => effect.noise?.density,
    (effect, value) => {
      if (effect.noise) effect.noise.density = value
    }
  ),
  opacity: number(
    (effect) => effect.noise?.opacity,
    (effect, value) => {
      if (effect.noise) effect.noise.opacity = value
    }
  ),
  secondaryColor: color(
    (effect) => effect.noise?.secondaryColor,
    (effect, value) => {
      if (effect.noise) effect.noise.secondaryColor = value
    }
  )
}

/** An effect field's value, or undefined where the effect keeps no such field. */
export function effectFieldValue(effect: Effect, field: EffectMotionField) {
  return ACCESS[field]?.get(effect)
}

/** Sets an effect field on `effect`, a copy the caller owns; a field it keeps nowhere is left. */
export function setEffectFieldValue(
  effect: Effect,
  field: EffectMotionField,
  value: number | Color
): void {
  ACCESS[field]?.set(effect, value)
}
