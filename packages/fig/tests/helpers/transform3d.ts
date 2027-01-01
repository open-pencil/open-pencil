import type { KiwiScene3d, KiwiTransform3d, NodeChange } from '@open-pencil/kiwi/fig/codec'
import { guid } from '@open-pencil/test-support/fig/guid'
import { childOf, pageRecords } from '@open-pencil/test-support/fig/page'

/** The component, the layer in it, and the instance of it that `turnedCard` makes. */
export const CARD = 3
export const FACE = 4
export const PLACED = 5

/** A turn of 30 degrees, in the single precision Figma saves it in. */
export const THIRTY_DEGREES = 0.5235987901687622

/** A fixed-order transform as Figma desktop writes one (live). */
export const fixedOrder = (
  turn: Partial<Record<'translateZ' | 'rotateX' | 'rotateY' | 'rotateZ', number>>
): KiwiTransform3d => ({
  type: 'FIXED_ORDER',
  value: {
    fixedOrderTransform3d: {
      perspective: -1,
      translateZ: 0,
      rotateX: 0,
      rotateY: 0,
      rotateZ: 0,
      ...turn
    }
  },
  backfaceHidden: false,
  visible: true
})

/** A scene as Figma desktop writes one, its viewer at the centre (live). */
export const scene = (fields: Partial<KiwiScene3d>): KiwiScene3d => ({
  perspective: -1,
  perspectiveOrigin: { x: { value: 0, units: 'RAW' }, y: { value: 0, units: 'RAW' } },
  preserve3d: false,
  visible: true,
  ...fields
})

/** A transform of every function Figma keeps of an imported one. */
export const FREEFORM: KiwiTransform3d = {
  type: 'FREEFORM',
  value: {
    transformFunctions: [
      { type: 'PERSPECTIVE', value: { perspective: 500 } },
      { type: 'ROTATE_Z', value: { rotateAngle: 1 } },
      { type: 'TRANSLATE_Z', value: { translateValue: 12 } },
      {
        type: 'MATRIX_3D',
        value: {
          matrix3d: {
            m00: 1,
            m01: 0,
            m02: 0,
            m03: 8,
            m10: 0,
            m11: 1,
            m12: 0,
            m13: 4,
            m20: 0,
            m21: 0,
            m22: 1,
            m23: 16,
            m30: 0,
            m31: 0,
            m32: -0.25,
            m33: 1
          }
        }
      }
    ]
  },
  backfaceHidden: true,
  visible: true
}

/** A component holding one layer, and an instance of it with these fields. */
export function turnedCard(
  card: Partial<NodeChange>,
  face: Partial<NodeChange>,
  placed: Partial<NodeChange> = {}
): NodeChange[] {
  const size = { x: 200, y: 120 }
  return [
    ...pageRecords(),
    { guid: guid(CARD), type: 'SYMBOL', name: 'Card', size, ...childOf(1, 'a'), ...card },
    {
      guid: guid(FACE),
      type: 'FRAME',
      name: 'Face',
      size: { x: 80, y: 60 },
      ...childOf(CARD, 'a'),
      ...face
    },
    {
      guid: guid(PLACED),
      type: 'INSTANCE',
      name: 'Placed',
      size,
      ...childOf(1, 'b'),
      symbolData: { symbolID: guid(CARD) },
      ...placed
    }
  ]
}
