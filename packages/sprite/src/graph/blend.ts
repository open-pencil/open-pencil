import type { AseBlendMode } from '#sprite/ase/model'
import { findKey } from 'es-toolkit'

import type { BlendMode } from '@open-pencil/scene-graph'

/**
 * How a layer draws each of the file's blend modes. Addition is Figma's linear dodge; subtract and
 * divide have no blend mode here and draw as Normal, the layer keeping them for the file.
 */
export const ASE_BLEND_MODE_DRAWN: Readonly<Record<AseBlendMode, BlendMode>> = {
  normal: 'NORMAL',
  multiply: 'MULTIPLY',
  screen: 'SCREEN',
  overlay: 'OVERLAY',
  darken: 'DARKEN',
  lighten: 'LIGHTEN',
  'color-dodge': 'COLOR_DODGE',
  'color-burn': 'COLOR_BURN',
  'hard-light': 'HARD_LIGHT',
  'soft-light': 'SOFT_LIGHT',
  difference: 'DIFFERENCE',
  exclusion: 'EXCLUSION',
  hue: 'HUE',
  saturation: 'SATURATION',
  color: 'COLOR',
  luminosity: 'LUMINOSITY',
  addition: 'LINEAR_DODGE',
  subtract: 'NORMAL',
  divide: 'NORMAL'
}

/** The file's blend mode for a layer's; one the format lacks, such as linear burn, is Normal. */
export function aseBlendMode(mode: BlendMode): AseBlendMode {
  const drawnAs = (drawn: BlendMode, ase: AseBlendMode) =>
    drawn === mode && ase !== 'subtract' && ase !== 'divide'
  return findKey(ASE_BLEND_MODE_DRAWN, drawnAs) ?? 'normal'
}
