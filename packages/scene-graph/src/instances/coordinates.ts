import { scaleNodeChanges } from '../scaling/node'
import { STROKE_WEIGHT_SIDES } from '../strokes'
import type { SceneNode } from '../types'
import { CORNER_RADIUS_SIDES } from '../variables/corners'
import type { SidedField } from '../variables/sides'
import { scaleVariableBindingUnits } from '../variables/units'

/**
 * A component's layer as its copy takes it: in the copy's coordinates, and with the corners and
 * stroke sides it draws joined spelled out side by side for a `copy` that set them apart, so the
 * sides the copy left alone take the value the component draws.
 */
export function sourceInTargetCoordinates(
  source: SceneNode,
  targetScale: number,
  copy?: SceneNode
): SceneNode {
  const factor = targetScale / source.componentScale
  if (!Number.isFinite(factor) || factor <= 0) throw new Error('Invalid component coordinate scale')
  const scaled =
    factor === 1
      ? source
      : {
          ...source,
          ...scaleNodeChanges(source, factor, true),
          ...scaleVariableBindingUnits(source, factor)
        }
  if (!copy) return scaled
  return withJoinedSides(
    withJoinedSides(scaled, copy, CORNER_RADIUS_SIDES),
    copy,
    STROKE_WEIGHT_SIDES
  )
}

function withJoinedSides(
  node: SceneNode,
  copy: SceneNode,
  { whole, sides, independent }: SidedField
): SceneNode {
  if (!copy[independent] || node[independent]) return node
  if (sides.every((side) => node[side] === node[whole])) return node
  return { ...node, ...Object.fromEntries(sides.map((side) => [side, node[whole]])) }
}
