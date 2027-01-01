// How layers turn out of the plane, and the space they turn in, as Figma and CSS have them.
import type { Scene3d, TransformOrigin } from './types'

export type {
  FixedOrderTransform3d,
  FreeformTransform3d,
  Scene3d,
  Transform3d,
  Transform3dFunction,
  TransformOrigin,
  TransformOriginAxis
} from './types'
export {
  drawnPlace,
  drawnTransform3d,
  getDrawnWorldMatrix,
  holdsPlanes,
  inItsSpace,
  isDrawnTilted,
  isTilted,
  layerTilt,
  paintsOverFlat,
  joinsSpace,
  pointOnDrawnLayer,
  sharesSpace,
  takesPerspective
} from './drawn'
export type { DrawnPlace, LayerPlacement, LayerTilt } from './drawn'
export { cssOrigin, cssTransform3d } from './css'
export { backToFront, keptBy, spacePlanes } from './planes'
export { flattened } from './space'
export type { PlaneCut, PlanePiece, SpacePlane } from './planes'
export {
  inFrontOfViewer,
  isAffine,
  projectedPoint,
  projectedPolygon,
  stretchAt,
  withoutPerspective
} from './projection'
export { takesScene3d, takesTransform3d } from './eligibility'
export { scaledMatrix, scaledScene3d, scaledTransform3d, scaledTransformOrigin } from './scale'

/** The fixed order with nothing turned or moved. */
export const NO_TURN = {
  type: 'FIXED_ORDER',
  translateZ: 0,
  rotateX: 0,
  rotateY: 0,
  rotateZ: 0
} as const

/** The perspective of a container that has none. */
export const NO_PERSPECTIVE = -1

/** An origin as a layer keeps it: null for the centre, where both CSS and Figma start. */
export function transformOriginOrCentre(origin: TransformOrigin): TransformOrigin | null {
  const centred = [origin.x, origin.y].every(
    ({ unit, value }) => unit === 'PERCENT' && value === 50
  )
  return centred ? null : origin
}

/** A scene as a container keeps it: null for one that changes nothing, as Figma reads it back. */
export function sceneOrNone(scene: Scene3d): Scene3d | null {
  const plain = scene.perspective < 0 && !scene.preserve3d && scene.visible
  return plain && !scene.perspectiveOrigin ? null : scene
}
