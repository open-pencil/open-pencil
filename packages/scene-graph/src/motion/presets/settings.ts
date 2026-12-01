import type { Vector } from '#scene-graph/primitives'
import type { Easing } from '#scene-graph/types'
import { easingPreset, isEasing } from '#scene-graph/variables/easing'

/** Figma's motion presets, by the names their definitions end with. */
export const MOTION_PRESET_KINDS = [
  'position',
  'scale',
  'rotation',
  'size',
  'opacity',
  'path',
  'text_stagger'
] as const
export type MotionPresetKind = (typeof MOTION_PRESET_KINDS)[number]

/** A preset setting's value: a choice or text, a number, a switch, or an easing. */
export type MotionPresetSetting = string | number | boolean | Easing

/**
 * A preset a layer applies, as Figma's motion presets are: its kind, the settings it was given
 * by name, and when it starts on the timeline. Settings it was not given take the preset's
 * defaults.
 */
export interface MotionPreset {
  kind: MotionPresetKind
  settings: Record<string, MotionPresetSetting>
  /** Seconds into the timeline the preset starts, as its `delay`. */
  offset: number
}

/** The settings a preset has when it was given none, as Figma's definitions declare them. */
const DEFAULTS: Record<string, MotionPresetSetting> = {
  duration: 0.5,
  type: '',
  direction: '',
  distance: 200,
  axis: 'xy',
  startX: 200,
  startY: 200,
  endX: 0,
  endY: 0,
  rotationDirection: 'clockwise',
  startFrame: 0,
  endFrame: 100,
  start: 180,
  end: 0,
  startWidth: 50,
  startHeight: 50,
  endWidth: 100,
  endHeight: 100
}

const KIND_DEFAULTS: Record<MotionPresetKind, Record<string, MotionPresetSetting>> = {
  position: { type: 'slide_in', direction: 'left' },
  // A custom scale's ends, as Figma's preset catalogue gives them (2026-12-01).
  scale: {
    type: 'scaleIn',
    amount: 120,
    axis: 'whCombined',
    wStartWithDivider: 120,
    hStartWithDivider: 120,
    hStartWithoutDivider: 120,
    wEndWithDivider: 100,
    wEndWithoutDivider: 100,
    hEndWithoutDivider: 100
  },
  rotation: { type: 'rotateIn', direction: 'clockwise', amount: 180 },
  size: { type: 'resize_in', amount: 50 },
  opacity: { type: 'fadeIn', amount: 0 },
  path: {
    type: 'draw',
    direction: 'forward',
    axis: 'pathTrimStart',
    segment: 10,
    pathStartStartFrame: 100,
    pathStartEndWithoutDivider: 0,
    pathEndStartWithoutDivider: 20,
    pathStartEndWithDivider: 80,
    pathEndStartWithDivider: 0,
    pathEndEndFrame: 100
  },
  // Text stagger, as Figma's preset catalogue gives it (2026-12-01).
  text_stagger: {
    positionEnabled: true,
    rotationEnabled: false,
    scaleEnabled: false,
    opacityEnabled: false,
    blurEnabled: false,
    animationDirection: 'in',
    direction: 'top',
    distance: 40,
    rotationDirection: 'clockwise',
    rotationAmount: 180,
    scaleAmount: 120,
    opacityAmount: 0,
    blurAmount: 20,
    textDelayGrouping: 'CHARACTER',
    presetStaggerOverlap: 50,
    textDelayOrder: 'LEFT_RIGHT',
    clipContent: false,
    elementTransformOriginMode: 'MATCH',
    elementTransformOriginX: 50,
    elementTransformOriginY: 50
  }
}

const own = (settings: Record<string, MotionPresetSetting>, name: string) =>
  Object.hasOwn(settings, name) ? settings[name] : undefined

export function settingOf(preset: MotionPreset, name: string): MotionPresetSetting | undefined {
  return own(preset.settings, name) ?? own(KIND_DEFAULTS[preset.kind], name) ?? own(DEFAULTS, name)
}

export const numberOf = (preset: MotionPreset, name: string) => {
  const value = settingOf(preset, name)
  return typeof value === 'number' ? value : 0
}
export const textOf = (preset: MotionPreset, name: string) => {
  const value = settingOf(preset, name)
  return typeof value === 'string' ? value : ''
}

/** A preset's easing: its own, or Figma's default, Ease out. */
export function presetEasing(preset: MotionPreset): Easing {
  const easing = settingOf(preset, 'easing')
  return typeof easing === 'object' && isEasing(easing) ? easing : easingPreset('OUT_CUBIC')
}

/** A preset's switch: its own, or the preset's default. */
export const flagOf = (preset: MotionPreset, name: string) => settingOf(preset, name) === true

/**
 * The way a position preset's direction moves a layer from its place, by the sides it names:
 * `left`, `top_right`, and so on; Left when it names none.
 */
export function directionOf(name: string): Vector {
  const toward = (back: string, forward: string) =>
    Number(name.includes(forward)) - Number(name.includes(back))
  const way = { x: toward('left', 'right'), y: toward('top', 'bottom') }
  return way.x === 0 && way.y === 0 ? { x: -1, y: 0 } : way
}
