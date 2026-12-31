import { isTransformed } from './coordinate'
import { enforcedAspectRatio } from './layout/aspect-ratio'
import type { Rect } from './primitives'
import type { ConstraintType, SceneNode } from './types'

type Size = Pick<Rect, 'width' | 'height'>
type ConstrainedNode = Pick<
  SceneNode,
  | 'type'
  | 'textAutoResize'
  | 'targetAspectRatio'
  | 'horizontalConstraint'
  | 'verticalConstraint'
  | 'rotation'
  | 'skew'
  | 'flipX'
  | 'flipY'
>

export interface BoundSides {
  width: boolean
  height: boolean
  keepRatio: boolean
}

function unstretched(constraint: ConstraintType): ConstraintType {
  return constraint === 'STRETCH' ? 'MIN' : constraint
}

export function placingConstraints(node: ConstrainedNode, bound: BoundSides | undefined) {
  return {
    horizontal: bound?.width ? unstretched(node.horizontalConstraint) : node.horizontalConstraint,
    vertical: bound?.height ? unstretched(node.verticalConstraint) : node.verticalConstraint,
    aspectRatio: bound?.keepRatio === false ? null : enforcedAspectRatio(node)
  }
}

function pinnedShare(constraint: ConstraintType): number {
  if (constraint === 'MAX') {
    return 1
  }
  return constraint === 'CENTER' ? 0.5 : 0
}

/** Figma turns a layer over where its stretch passes zero, then loses its place; this never does. */
export function movedByLockedRatio(
  node: ConstrainedNode,
  bound: BoundSides | undefined,
  frameBefore: Size,
  frameAfter: Size
): Pick<Rect, 'x' | 'y'> {
  const follows = bound?.width && bound.height && !isTransformed(node)
  const ratio = follows ? enforcedAspectRatio(node) : null
  if (ratio === null) {
    return { x: 0, y: 0 }
  }
  const stretch = (side: keyof Size, constraint: ConstraintType) =>
    constraint === 'STRETCH' ? Math.round(frameAfter[side]) - Math.round(frameBefore[side]) : 0
  const { horizontalConstraint: horizontal, verticalConstraint: vertical } = node
  return {
    x: -stretch('height', vertical) * ratio * pinnedShare(horizontal),
    y: (-stretch('width', horizontal) / ratio) * pinnedShare(vertical)
  }
}
