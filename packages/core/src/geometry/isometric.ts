import type { SceneNode } from '@open-pencil/scene-graph'

export type IsometricFace = 'top' | 'left' | 'right'

type Turn = Pick<SceneNode, 'rotation' | 'skew'>

/**
 * The turn and skew that lay a layer on each visible face of an isometric cube. A skewed axis keeps
 * its length, so the faces are equally foreshortened and join without scaling the layers.
 */
export const ISOMETRIC_FACES: Readonly<Record<IsometricFace, Turn>> = {
  top: { rotation: 30, skew: -30 },
  left: { rotation: 30, skew: 30 },
  right: { rotation: -30, skew: -30 }
}
