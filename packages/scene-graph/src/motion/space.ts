import { NO_PERSPECTIVE, NO_TURN, sceneOrNone } from '../transform3d'
import type { FixedOrderTransform3d } from '../transform3d'
import type { SceneNode } from '../types'
import { motionFieldRest, type MotionField } from './fields'
import type { KeyframeValue } from './types'

/** The part of a layer's 3D transform each motion field that turns it in space replaces. */
const TURNS = {
  translationZ: 'translateZ',
  rotationX: 'rotateX',
  rotationY: 'rotateY',
  rotationZ: 'rotateZ'
} as const satisfies Partial<Record<MotionField, keyof FixedOrderTransform3d>>

export type TurnMotionField = keyof typeof TURNS

/** The motion fields that turn a layer in space. */
export const TURN_MOTION_FIELDS = Object.keys(TURNS) as TurnMotionField[]

export const isTurnMotionField = (field: MotionField): field is TurnMotionField =>
  Object.hasOwn(TURNS, field)

/**
 * The turn of a layer's own its tracks start from. One kept as functions has no angles of its own,
 * so its tracks turn the layer from rest.
 */
const ownTurn = ({ transform3d }: Pick<SceneNode, 'transform3d'>) =>
  transform3d?.type === 'FIXED_ORDER' ? transform3d : NO_TURN

/**
 * A motion field's value when no track moves it: the layer's own turn in space and perspective,
 * which Figma's tracks replace, and for a field a layer has only while it animates, its rest.
 */
export function motionFieldBase(
  node: Pick<SceneNode, 'transform3d' | 'scene3d'>,
  field: MotionField
): KeyframeValue {
  if (isTurnMotionField(field)) return { type: 'FLOAT', value: ownTurn(node)[TURNS[field]] }
  if (field === 'perspective') {
    return { type: 'FLOAT', value: node.scene3d?.perspective ?? NO_PERSPECTIVE }
  }
  return motionFieldRest(field)
}

/** The layer's turn in space and the perspective its layers are seen in, as `values` change them. */
export function animatedSpace(
  node: Pick<SceneNode, 'transform3d' | 'scene3d'>,
  values: ReadonlyMap<string, KeyframeValue>
): Partial<Pick<SceneNode, 'transform3d' | 'scene3d'>> {
  const fields: Partial<Pick<SceneNode, 'transform3d' | 'scene3d'>> = {}
  const turn: Partial<FixedOrderTransform3d> = {}
  for (const field of TURN_MOTION_FIELDS) {
    const value = values.get(`motion/${field}`)
    if (value?.type === 'FLOAT') turn[TURNS[field]] = value.value
  }
  if (Object.keys(turn).length > 0) {
    fields.transform3d = {
      ...ownTurn(node),
      ...turn,
      backfaceVisible: node.transform3d?.backfaceVisible ?? true,
      visible: node.transform3d?.visible ?? true
    }
  }
  const perspective = values.get('motion/perspective')
  if (perspective?.type === 'FLOAT') {
    const scene = node.scene3d ?? { perspectiveOrigin: null, preserve3d: false, visible: true }
    fields.scene3d = sceneOrNone({ ...scene, perspective: perspective.value })
  }
  return fields
}
