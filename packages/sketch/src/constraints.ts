import type { ConstraintType, SceneNode } from '@open-pencil/scene-graph'

/**
 * Sketch's `resizingConstraint` keeps one bit per edge and size, cleared where the layer is pinned
 * or its size fixed: right 1, width 2, left 4, bottom 8, height 16, top 32. All set, 63, pins
 * nothing, and the layer scales with its parent.
 */
const RIGHT = 1
const WIDTH = 2
const LEFT = 4
const BOTTOM = 8
const HEIGHT = 16
const TOP = 32

function axis(bits: number, start: number, end: number, size: number): ConstraintType {
  const pinsStart = (bits & start) === 0
  const pinsEnd = (bits & end) === 0
  if (pinsStart && pinsEnd) return 'STRETCH'
  if (pinsStart) return 'MIN'
  if (pinsEnd) return 'MAX'
  // Pinned to neither edge, a fixed size stays centred; a free one scales with its parent.
  return (bits & size) === 0 ? 'CENTER' : 'SCALE'
}

/** How a layer follows its parent's resizing, as Sketch's resizing constraints say. */
export function constraints(resizingConstraint: number): Partial<SceneNode> {
  return {
    horizontalConstraint: axis(resizingConstraint, LEFT, RIGHT, WIDTH),
    verticalConstraint: axis(resizingConstraint, TOP, BOTTOM, HEIGHT)
  }
}
