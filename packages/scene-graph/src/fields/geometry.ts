import type { SceneNode } from '../types'

/** Placement/orientation only; dimensions are a separate geometry contract. */
export const TRANSFORM_FIELDS = [
  'x',
  'y',
  'rotation',
  'skew',
  'flipX',
  'flipY'
] as const satisfies readonly (keyof SceneNode)[]
/** How a layer turns out of the plane, and the space it gives the layers in it. */
export const DEPTH_FIELDS = [
  'transform3d',
  'transformOrigin',
  'scene3d'
] as const satisfies readonly (keyof SceneNode)[]
export const SIZE_FIELDS = ['width', 'height'] as const satisfies readonly (keyof SceneNode)[]

/**
 * What `reparentNode` may change, besides the position, to keep a layer as it is drawn. A
 * connector's free ends change too, which the editor records as it carries them.
 */
export const REPARENTED_SHAPE_FIELDS = [
  'rotation',
  'skew',
  'flipX',
  'flipY',
  ...SIZE_FIELDS,
  'vectorNetwork',
  'fillGeometry',
  'strokeGeometry',
  'keyframeTracks'
] as const satisfies readonly (keyof SceneNode)[]
