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
  /** The applied preset's own ID, as Figma's preset instance has one, which the plugin API names. */
  id?: string
  kind: MotionPresetKind
  settings: Record<string, MotionPresetSetting>
  /** Seconds into the timeline the preset starts, as its `delay`. */
  offset: number
}

/** What a preset setting takes, as Figma's catalogue of presets declares it. */
export type MotionPresetSettingType = 'number' | 'boolean' | 'easing' | readonly string[]

/** A preset setting as Figma's catalogue declares it: what it takes, its default, and its unit. */
export interface MotionPresetSettingSpec {
  type: MotionPresetSettingType
  default: MotionPresetSetting
  /** The unit the catalogue gives it: `px`, `%`, `°`, or `s`. */
  unit?: string
}

const number = (value: number, unit?: string): MotionPresetSettingSpec => ({
  type: 'number',
  default: value,
  ...(unit && { unit })
})
const flag = (value: boolean): MotionPresetSettingSpec => ({ type: 'boolean', default: value })
const choice = (choices: readonly string[], value: string): MotionPresetSettingSpec => ({
  type: choices,
  default: value
})

/** The timing every preset takes: its delay, which is its start on the timeline, and duration. */
const TIMING: Record<string, MotionPresetSettingSpec> = {
  delay: number(0, 's'),
  duration: number(0.5, 's'),
  easing: { type: 'easing', default: easingPreset('OUT_CUBIC') }
}

/** The settings each preset takes, with their defaults, as Figma's catalogue gives them (2026-12-01). */
const SETTINGS: Record<MotionPresetKind, Record<string, MotionPresetSettingSpec>> = {
  position: {
    type: choice(['slide_in', 'slide_out', 'custom'], 'slide_in'),
    direction: choice(
      ['left', 'right', 'top', 'bottom', 'top_left', 'top_right', 'bottom_left', 'bottom_right'],
      'left'
    ),
    distance: number(200),
    axis: choice(['x', 'y', 'xy'], 'xy'),
    startX: number(200),
    startY: number(200),
    endX: number(0),
    endY: number(0),
    ...TIMING
  },
  scale: {
    type: choice(['scaleIn', 'scaleOut', 'custom'], 'scaleIn'),
    axis: choice(['w', 'h', 'whCombined'], 'whCombined'),
    amount: number(120, '%'),
    wStartWithDivider: number(120, '%'),
    wEndWithoutDivider: number(100, '%'),
    hStartWithoutDivider: number(120, '%'),
    wEndWithDivider: number(100, '%'),
    hStartWithDivider: number(120, '%'),
    hEndWithoutDivider: number(100, '%'),
    ...TIMING
  },
  rotation: {
    type: choice(['rotateIn', 'rotateOut', 'custom'], 'rotateIn'),
    direction: choice(['clockwise', 'counterClockwise'], 'clockwise'),
    amount: number(180, '°'),
    start: number(180, '°'),
    end: number(0, '°'),
    ...TIMING
  },
  size: {
    type: choice(['resize_in', 'resize_out', 'custom'], 'resize_in'),
    amount: number(50),
    axis: choice(['x', 'y', 'xy'], 'xy'),
    startWidth: number(50),
    startHeight: number(50),
    endWidth: number(100),
    endHeight: number(100),
    ...TIMING
  },
  opacity: {
    type: choice(['fadeIn', 'fadeOut', 'custom'], 'fadeIn'),
    amount: number(0, '%'),
    startFrame: number(0, '%'),
    endFrame: number(100, '%'),
    ...TIMING
  },
  path: {
    type: choice(['draw', 'erase', 'travel', 'custom'], 'draw'),
    direction: choice(['forward', 'reverse'], 'forward'),
    axis: choice(['pathTrimStart', 'pathTrimEnd', 'combined'], 'pathTrimStart'),
    segment: number(10, '%'),
    pathStartStartFrame: number(100, '%'),
    pathStartEndWithoutDivider: number(0, '%'),
    pathEndStartWithoutDivider: number(20, '%'),
    pathStartEndWithDivider: number(80, '%'),
    pathEndStartWithDivider: number(0, '%'),
    pathEndEndFrame: number(100, '%'),
    ...TIMING
  },
  text_stagger: {
    positionEnabled: flag(true),
    positionVisible: flag(true),
    rotationEnabled: flag(false),
    rotationVisible: flag(true),
    scaleEnabled: flag(false),
    scaleVisible: flag(true),
    opacityEnabled: flag(false),
    opacityVisible: flag(true),
    blurEnabled: flag(false),
    blurVisible: flag(true),
    animationDirection: choice(['in', 'out'], 'in'),
    direction: choice(
      ['left', 'right', 'top', 'bottom', 'top_left', 'top_right', 'bottom_left', 'bottom_right'],
      'top'
    ),
    distance: number(40, 'px'),
    rotationDirection: choice(['clockwise', 'counterClockwise'], 'clockwise'),
    rotationAmount: number(180, '°'),
    scaleAmount: number(120, '%'),
    opacityAmount: number(0, '%'),
    blurAmount: number(20, 'px'),
    textDelayGrouping: choice(
      ['CHARACTER', 'CHARACTER_NO_WHITESPACE', 'WORD', 'LINE', 'PARAGRAPH'],
      'CHARACTER'
    ),
    presetStaggerOverlap: number(50, '%'),
    textDelayOrder: choice(['LEFT_RIGHT', 'RIGHT_LEFT', 'CENTER_OUT', 'RANDOM'], 'LEFT_RIGHT'),
    clipContent: flag(false),
    elementTransformOriginMode: choice(
      ['MATCH', 'CHARACTER', 'WORD', 'LINE', 'PARAGRAPH'],
      'MATCH'
    ),
    elementTransformOriginX: number(50, '%'),
    elementTransformOriginY: number(50, '%'),
    ...TIMING
  }
}

/** The settings a preset takes, by name, with their defaults: its own, then its timing. */
export function motionPresetSettings(
  kind: MotionPresetKind
): Record<string, MotionPresetSettingSpec> {
  return SETTINGS[kind]
}

/** The style ID Figma's plugin API gives each preset, as `figma.motion.figmaAnimationStyles()` lists it. */
export const MOTION_PRESET_STYLE_IDS: Record<MotionPresetKind, string> = {
  position: 'Position',
  scale: 'Scale',
  rotation: 'Rotation',
  size: 'Size',
  opacity: 'Opacity',
  path: 'Path',
  text_stagger: 'TextStagger'
}

const own = <T>(settings: Record<string, T>, name: string) =>
  Object.hasOwn(settings, name) ? settings[name] : undefined

/** A preset's setting: its own, or the preset's default. */
export function presetSetting(preset: MotionPreset, name: string): MotionPresetSetting | undefined {
  return own(preset.settings, name) ?? own(SETTINGS[preset.kind], name)?.default
}

export const numberOf = (preset: MotionPreset, name: string) => {
  const value = presetSetting(preset, name)
  return typeof value === 'number' ? value : 0
}
export const textOf = (preset: MotionPreset, name: string) => {
  const value = presetSetting(preset, name)
  return typeof value === 'string' ? value : ''
}

/** A preset's easing: its own, or Figma's default, Ease out. */
export function presetEasing(preset: MotionPreset): Easing {
  const easing = presetSetting(preset, 'easing')
  return typeof easing === 'object' && isEasing(easing) ? easing : easingPreset('OUT_CUBIC')
}

/** A preset's switch: its own, or the preset's default. */
export const flagOf = (preset: MotionPreset, name: string) => presetSetting(preset, name) === true

/**
 * The way a position preset's direction moves a layer from its place, by the sides it names:
 * `left`, `top_right`, and so on; Left when it names none.
 */
export function presetDirection(name: string): Vector {
  const toward = (back: string, forward: string) =>
    Number(name.includes(forward)) - Number(name.includes(back))
  const way = { x: toward('left', 'right'), y: toward('top', 'bottom') }
  return way.x === 0 && way.y === 0 ? { x: -1, y: 0 } : way
}
