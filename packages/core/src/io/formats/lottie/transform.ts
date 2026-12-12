import type { SceneNode } from '@open-pencil/scene-graph'
import { getNodeLocalMatrix } from '@open-pencil/scene-graph/coordinate'
import Matrix, { type Mat3 } from '@open-pencil/scene-graph/matrix'
import type { MotionTransform } from '@open-pencil/scene-graph/motion'
import type { Vector } from '@open-pencil/scene-graph/primitives'

import type { LottieTransform } from './model'

/** How far a matrix may shear before a transform without skew is told it is only near it. */
const SHEAR_TOLERANCE = 1e-3

const DEGREES = 180 / Math.PI

/** A transform that leaves a layer, or a group as its last item, where it is. */
export function identityTransform(): LottieTransform {
  return {
    a: { a: 0, k: [0, 0] },
    p: { a: 0, k: [0, 0] },
    s: { a: 0, k: [100, 100] },
    r: { a: 0, k: 0 },
    o: { a: 0, k: 100 }
  }
}

/** A transform as Lottie places a layer: what it does to `anchor`, turned, then scaled. */
export interface PlacedTransform {
  transform: LottieTransform
  /** Whether the matrix shears, which a transform without skew draws only near. */
  sheared: boolean
}

/**
 * `matrix` as a Lottie transform about `anchor`, a point of the layer's own space: the turn the
 * matrix makes, taken within a whole number of turns of `turnHint` so a layer that spins keeps
 * its turns, and the scale along the layer's own axes, the second negative for a reflection.
 */
export function lottieTransformOf(
  matrix: Mat3,
  anchor: Vector,
  turnHint: number,
  opacity = 1
): PlacedTransform {
  const [a, b, , c, d] = matrix
  const scaleX = Math.hypot(a, c)
  const determinant = a * d - b * c
  const scaleY = scaleX > 0 ? determinant / scaleX : Math.hypot(b, d)
  // A layer scaled to nothing along its first axis still turns: its second axis says how far.
  const turn = (scaleX > 0 ? Math.atan2(c, a) : Math.atan2(-b, d)) * DEGREES
  const rotation = turn + 360 * Math.round((turnHint - turn) / 360)
  const shear = scaleX > 0 && determinant !== 0 ? (a * b + c * d) / (scaleX * scaleX) : 0
  const position = Matrix.mapPoint(matrix, anchor)
  return {
    transform: {
      a: { a: 0, k: [anchor.x, anchor.y] },
      p: { a: 0, k: [position.x, position.y] },
      s: { a: 0, k: [scaleX * 100, scaleY * 100] },
      r: { a: 0, k: rotation },
      o: { a: 0, k: opacity * 100 }
    },
    sheared: Math.abs(shear) > SHEAR_TOLERANCE
  }
}

/**
 * Where a layer is drawn in its parent at a moment: its own place, size, reflection and turn,
 * under the move, turn and scale its motion adds about its centre in the parent's axes, as the
 * canvas draws it (`packages/core/src/canvas/layer-motion.ts`).
 */
export function layerMatrix(node: SceneNode, motion: MotionTransform): Mat3 {
  const orientation = getNodeLocalMatrix(node, { x: 0, y: 0 })
  const centre = Matrix.mapPoint(orientation, { x: node.width / 2, y: node.height / 2 })
  return Matrix.multiply(
    Matrix.translated(node.x + motion.x, node.y + motion.y),
    Matrix.rotated((motion.rotation * Math.PI) / 180, centre.x, centre.y),
    Matrix.scaled(motion.scaleX, motion.scaleY, centre.x, centre.y),
    orientation
  )
}

/**
 * The turn a layer makes, in degrees, counted through every whole turn: its own turn and its
 * motion's, as a reflection changes them when taken out as a negative vertical scale.
 */
export function layerTurn(node: SceneNode, motion: MotionTransform): number {
  const own = node.rotation
  if (node.flipX && node.flipY) return motion.rotation + own + 180
  if (node.flipX) return motion.rotation + 180 - own
  if (node.flipY) return motion.rotation - own
  return motion.rotation + own
}
