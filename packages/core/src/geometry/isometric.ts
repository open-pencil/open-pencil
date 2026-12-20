import type { SceneGraph, SceneNode } from '@open-pencil/scene-graph'
import { layerRotates } from '@open-pencil/scene-graph/generated'
import { slotScope } from '@open-pencil/scene-graph/slots'

export type IsometricFace = 'top' | 'left' | 'right'

type Turn = Pick<SceneNode, 'rotation' | 'skew'>
type Mirrors = Pick<SceneNode, 'flipX' | 'flipY'>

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

/**
 * Whether a layer can be skewed or laid on a face. A sticky note or connector stays upright, and a
 * layer inside an instance takes its turn from its component.
 */
export function takesSkew(graph: SceneGraph, node: SceneNode): boolean {
  if (!layerRotates(node)) return false
  return !node.parentId || slotScope(graph, node.parentId).kind !== 'locked'
}

/** The turn that draws a layer on a face. One mirrored once leans the other way, so its turn does. */
export function isometricTurn(face: IsometricFace, { flipX, flipY }: Mirrors): Turn {
  const { rotation, skew } = ISOMETRIC_FACES[face]
  return flipX === flipY ? { rotation, skew } : { rotation: -rotation, skew: -skew }
}

/** The cube face a layer lies on, or null when it lies on none. */
export function isometricFace(node: Turn & Mirrors): IsometricFace | null {
  const same = (a: number, b: number) => Math.abs(a - b) < SAME_ANGLE
  // Turning a layer all the way round leaves it where it was, at another number of degrees.
  const sameTurn = (a: number, b: number) => same(((((a - b) % 360) + 540) % 360) - 180, 0)
  const faces: IsometricFace[] = ['top', 'left', 'right']
  return (
    faces.find((face) => {
      const { rotation, skew } = isometricTurn(face, node)
      return sameTurn(node.rotation, rotation) && same(node.skew, skew)
    }) ?? null
  )
}
