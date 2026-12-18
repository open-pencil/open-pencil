import type { Matrix, Vector } from '@open-pencil/kiwi/fig'
import type { NodeChange } from '@open-pencil/kiwi/fig/codec'
import { constrainedChildRect, type ConstrainedRect } from '@open-pencil/scene-graph/resize'

import { mapConstraint, recordAspectRatio } from '../node-change/convert'
import type { InstanceOccurrence } from './occurrence/types'
import { growInheritedOutlineScale } from './scale/outline'
import { uniformScaleOf } from './types'

export function applyPlacedConstraints(
  root: InstanceOccurrence,
  base: InstanceOccurrence | null,
  source: NodeChange
): void {
  if (!base?.properties.size || !source.size) return
  const scale = uniformScaleOf(source)
  resizeFreeformOccurrence(
    root,
    { x: base.properties.size.x * scale, y: base.properties.size.y * scale },
    source.size
  )
}

/** Apply freeform resize constraints in occurrence coordinates before saved derived bounds. */
export function resizeFreeformOccurrence(
  root: InstanceOccurrence,
  before: Vector,
  after: Vector
): void {
  if (before.x === after.x && before.y === after.y) {
    return
  }
  const autoLayout = root.properties.stackMode && root.properties.stackMode !== 'NONE'
  for (const child of root.children) {
    const props = child.properties
    if (autoLayout && props.stackPositioning !== 'ABSOLUTE') {
      continue
    }
    if (!props.size) {
      continue
    }
    const transform = props.transform ?? { m00: 1, m01: 0, m02: 0, m10: 0, m11: 1, m12: 0 }
    const rect = constrainedChildRect(
      { x: transform.m02, y: transform.m12, width: props.size.x, height: props.size.y },
      { width: before.x, height: before.y },
      { width: after.x, height: after.y },
      mapConstraint(props.horizontalConstraint),
      mapConstraint(props.verticalConstraint),
      recordAspectRatio(props)
    )
    const size = { x: rect.width, y: rect.height }
    resizeFreeformOccurrence(child, props.size, size)
    if (props.type === 'VECTOR' && props.size.x > 0 && props.size.y > 0) {
      growInheritedOutlineScale(child, size.x / props.size.x, size.y / props.size.y)
    }
    props.size = size
    props.transform = placedTransform(transform, rect)
  }
}

function placedTransform(transform: Matrix, rect: ConstrainedRect): Matrix {
  const placed = { ...transform, m02: rect.x, m12: rect.y }
  if (rect.flipsX) {
    placed.m00 = -transform.m00
    placed.m10 = -transform.m10
    placed.m02 += rect.width * transform.m00
    placed.m12 += rect.width * transform.m10
  }
  if (rect.flipsY) {
    placed.m01 = -transform.m01
    placed.m11 = -transform.m11
    placed.m02 += rect.height * transform.m01
    placed.m12 += rect.height * transform.m11
  }
  return placed
}
