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

/** An angle read back from a file's matrix is off by a rounding error, never by this much. */
const SAME_ANGLE = 0.01

/** The cube face a layer lies on, or null when it lies on none. */
export function isometricFace(node: Turn): IsometricFace | null {
  const same = (a: number, b: number) => Math.abs(a - b) < SAME_ANGLE
  // Turning a layer all the way round leaves it where it was, at another number of degrees.
  const sameTurn = (a: number, b: number) => same(((((a - b) % 360) + 540) % 360) - 180, 0)
  const faces: IsometricFace[] = ['top', 'left', 'right']
  return (
    faces.find((face) => {
      const { rotation, skew } = ISOMETRIC_FACES[face]
      return sameTurn(node.rotation, rotation) && same(node.skew, skew)
    }) ?? null
  )
}
