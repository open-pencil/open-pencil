import type { KeyframeValue } from './types'

/**
 * Layer fields a track can animate, by the names the layer keeps them under. A track on one of
 * these starts from the layer's own value.
 */
export const ANIMATABLE_NODE_FIELDS = [
  'opacity',
  'width',
  'height',
  'cornerRadius',
  'topLeftRadius',
  'topRightRadius',
  'bottomLeftRadius',
  'bottomRightRadius',
  'strokeWeight',
  'borderTopWeight',
  'borderBottomWeight',
  'borderLeftWeight',
  'borderRightWeight',
  'itemSpacing',
  'counterAxisSpacing',
  'paddingLeft',
  'paddingTop',
  'paddingRight',
  'paddingBottom',
  'gridRowGap',
  'gridColumnGap'
] as const
export type AnimatableNodeField = (typeof ANIMATABLE_NODE_FIELDS)[number]

/**
 * What a layer has only while it animates, at rest when no track moves it: a move, turn and
 * scale on top of where layout puts the layer, about its centre, the same in depth, and how much
 * of a path draws. The pairs (`translation`, `scale`) move both axes with one track.
 */
export const MOTION_FIELD_REST = {
  translationX: 0,
  translationY: 0,
  translation: { x: 0, y: 0 },
  rotation: 0,
  scaleX: 1,
  scaleY: 1,
  scale: { x: 1, y: 1 },
  translationZ: 0,
  rotationX: 0,
  rotationY: 0,
  rotationZ: 0,
  perspective: -1,
  trimStart: 0,
  trimEnd: 1
} as const
export type MotionField = keyof typeof MOTION_FIELD_REST

/** The paint fields a track animates, on a fill or stroke by its index. */
export const PAINT_MOTION_FIELDS = ['color', 'opacity'] as const
export type PaintMotionField = (typeof PAINT_MOTION_FIELDS)[number]

/** The effect fields a track animates, on an effect by its index. */
export const EFFECT_MOTION_FIELDS = [
  'offsetX',
  'offsetY',
  'radius',
  'spread',
  'color',
  'refractionRadius',
  'specularAngle',
  'specularIntensity',
  'chromaticAberration',
  'splay',
  'refractionIntensity',
  'startRadius',
  'startOffsetX',
  'startOffsetY',
  'endOffsetX',
  'endOffsetY',
  'noiseSizeX',
  'noiseSizeY',
  'density',
  'opacity',
  'secondaryColor'
] as const
export type EffectMotionField = (typeof EFFECT_MOTION_FIELDS)[number]

/** The address of a track that changes the shape of a layer's path. */
export const SHAPE_ADDRESS = 'shape'

/**
 * What a track animates, by the address a layer keeps its tracks under: a layer field
 * (`opacity`), a motion field (`motion/translationX`), a field of a paint or effect
 * (`fills/0/color`, `effects/1/radius`), the addresses variable bindings use, or the shape of a
 * vector layer's path (`shape`).
 */
export type MotionTarget =
  | { kind: 'shape' }
  | { kind: 'node'; field: AnimatableNodeField }
  | { kind: 'motion'; field: MotionField }
  | { kind: 'paint'; list: 'fills' | 'strokes'; index: number; field: PaintMotionField }
  | { kind: 'effect'; index: number; field: EffectMotionField }

const includes = <T extends string>(list: readonly T[], value: string): value is T =>
  (list as readonly string[]).includes(value)

const ITEM_ADDRESS = /^(fills|strokes|effects)\/(\d+)\/(\w+)$/

/** What a track address names, or null for an address no track can have. */
export function motionTarget(address: string): MotionTarget | null {
  if (address === SHAPE_ADDRESS) return { kind: 'shape' }
  if (includes(ANIMATABLE_NODE_FIELDS, address)) return { kind: 'node', field: address }
  if (address.startsWith('motion/')) {
    const field = address.slice('motion/'.length)
    return Object.hasOwn(MOTION_FIELD_REST, field)
      ? { kind: 'motion', field: field as MotionField }
      : null
  }
  const match = ITEM_ADDRESS.exec(address)
  if (!match) return null
  const [, list, index, field] = match
  if (list === 'effects')
    return includes(EFFECT_MOTION_FIELDS, field)
      ? { kind: 'effect', index: Number(index), field }
      : null
  return includes(PAINT_MOTION_FIELDS, field)
    ? { kind: 'paint', list: list === 'fills' ? 'fills' : 'strokes', index: Number(index), field }
    : null
}

/** The address a layer keeps a track for `target` under. */
export function motionAddress(target: MotionTarget): string {
  if (target.kind === 'shape') return SHAPE_ADDRESS
  if (target.kind === 'node') return target.field
  if (target.kind === 'motion') return `motion/${target.field}`
  if (target.kind === 'paint') return `${target.list}/${target.index}/${target.field}`
  return `effects/${target.index}/${target.field}`
}

/** A motion field's value when no track moves it. */
export function motionFieldRest(field: MotionField): KeyframeValue {
  const rest = MOTION_FIELD_REST[field]
  return typeof rest === 'number'
    ? { type: 'FLOAT', value: rest }
    : { type: 'VECTOR', value: { ...rest } }
}
