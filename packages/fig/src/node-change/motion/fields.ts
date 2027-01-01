import {
  ANIMATABLE_NODE_FIELDS,
  EFFECT_MOTION_FIELDS,
  type EffectMotionField,
  type MotionField,
  type PaintMotionField
} from '@open-pencil/scene-graph/motion'

import { VARIABLE_BINDING_FIELDS } from '../variable/bindings'

/** The `variableField` a file binds each motion field's track under. */
const MOTION_VARIABLE_FIELDS: Record<MotionField, string> = {
  translationX: 'MOTION_TRANSLATION_X',
  translationY: 'MOTION_TRANSLATION_Y',
  translation: 'MOTION_TRANSLATION_XY',
  rotation: 'MOTION_ROTATION',
  scaleX: 'MOTION_SCALE_X',
  scaleY: 'MOTION_SCALE_Y',
  scale: 'MOTION_SCALE_XY',
  translationZ: 'TRANSFORM_3D_TRANSLATION_Z',
  rotationX: 'TRANSFORM_3D_ROTATION_X',
  rotationY: 'TRANSFORM_3D_ROTATION_Y',
  rotationZ: 'TRANSFORM_3D_ROTATION_Z',
  perspective: 'SCENE_3D_PERSPECTIVE',
  trimStart: 'PATH_TRIM_START',
  trimEnd: 'PATH_TRIM_END'
}

/** Track addresses by the `variableField` a file binds them under, for layer and motion fields. */
export const ADDRESS_BY_VARIABLE_FIELD: ReadonlyMap<string, string> = new Map([
  ...ANIMATABLE_NODE_FIELDS.map((field) => [VARIABLE_BINDING_FIELDS[field], field] as const),
  ...Object.entries(MOTION_VARIABLE_FIELDS).map(
    ([field, kiwi]) => [kiwi, `motion/${field}`] as const
  )
])

/** The `variableField` a file binds a layer or motion field's track under. */
export const VARIABLE_FIELD_BY_ADDRESS: ReadonlyMap<string, string> = new Map(
  [...ADDRESS_BY_VARIABLE_FIELD].map(([kiwi, address]) => [address, kiwi])
)

/** The field of a `.fig` paint that holds each animated paint field. */
export const PAINT_MOTION_VARIABLE_FIELDS = {
  color: 'colorVar',
  opacity: 'opacityVar'
} as const satisfies Record<PaintMotionField, string>

const EFFECT_FIELD_EXCEPTIONS: Partial<Record<EffectMotionField, string>> = {
  offsetX: 'xVar',
  offsetY: 'yVar',
  opacity: 'effectOpacityVar'
}

/** The field of a `.fig` effect that holds each animated effect field. */
export const EFFECT_MOTION_VARIABLE_FIELDS: Readonly<Record<EffectMotionField, string>> =
  Object.fromEntries(
    EFFECT_MOTION_FIELDS.map((field) => [field, EFFECT_FIELD_EXCEPTIONS[field] ?? `${field}Var`])
  ) as Record<EffectMotionField, string>

const RADIANS = Math.PI / 180

/**
 * How many of a file's units one of the layer's own is, for the fields a file keeps in other ones,
 * in keyframes and the expressions around them: percent for opacity, and radians for turns, with
 * the turn on the plane clockwise where a track's own is counterclockwise.
 */
const FILE_UNITS: Readonly<Partial<Record<string, number>>> = {
  opacity: 100,
  'motion/rotation': -RADIANS,
  'motion/rotationX': RADIANS,
  'motion/rotationY': RADIANS,
  'motion/rotationZ': RADIANS
}

/** How many of a file's units one of the units of the field at `address` is. */
export const fileUnitsOf = (address: string): number => FILE_UNITS[address] ?? 1

/**
 * Records that hold a layer's motion rather than being layers: keyframe tracks, their keyframes,
 * and applied presets, all on the internal canvas.
 */
export const MOTION_RECORD_TYPES: ReadonlySet<string> = new Set([
  'KEYFRAME_TRACK',
  'KEYFRAME',
  'ANIMATION_PRESET_INSTANCE'
])
