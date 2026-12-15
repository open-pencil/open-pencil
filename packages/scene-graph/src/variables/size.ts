import { omit } from 'es-toolkit/object'

import { SIZE_FIELDS } from '../fields/geometry'
import type { SceneGraph } from '../graph'
import { enforcedAspectRatio, sizeKeepingAspectRatio } from '../layout/aspect-ratio'
import { layoutSizing, type LayoutSizingAxis } from '../layout/sizing'
import { resizedGeometryChanges } from '../resize'
import type { SceneNode } from '../types'
import type { VariableBindings } from './style-bindings'

export type SizeField = (typeof SIZE_FIELDS)[number]

type SizeChanges = Pick<Partial<SceneNode>, SizeField>

const OTHER_SIZE_FIELD: Record<SizeField, SizeField> = { width: 'height', height: 'width' }
export const SIZE_AXIS: Record<SizeField, LayoutSizingAxis> = {
  width: 'HORIZONTAL',
  height: 'VERTICAL'
}

export function isSizeField(field: string): field is SizeField {
  return field === 'width' || field === 'height'
}

export function sizeFollowingLockedRatio(
  graph: SceneGraph,
  node: SceneNode,
  field: SizeField,
  value: number,
  overridden: (field: SizeField) => boolean
): SizeChanges {
  const ratio = enforcedAspectRatio(node)
  const follower = OTHER_SIZE_FIELD[field]
  if (ratio === null || node[field] === value) {
    return {}
  }
  if (follower in node.boundVariables || overridden(follower)) {
    return {}
  }
  if (layoutSizing(graph, node, SIZE_AXIS[follower]) !== 'FIXED') {
    return {}
  }
  return { [follower]: sizeKeepingAspectRatio(ratio, field, value)[follower] }
}

function lockedRatioFollower(
  graph: SceneGraph,
  node: SceneNode,
  sized: SizeChanges,
  overridden: (field: SizeField) => boolean
): SizeChanges {
  for (const field of SIZE_FIELDS) {
    const value = sized[field]
    if (value !== undefined) {
      return sizeFollowingLockedRatio(graph, node, field, value, overridden)
    }
  }
  return {}
}

/**
 * The paths and outlines a layer takes when a bound width or height in `sized` resizes it, scaled
 * as a resize scales them. Strokes a resize of path text scales keep a bound weight instead.
 */
function boundSizeGeometry(
  node: SceneNode,
  sized: SizeChanges,
  bindings: VariableBindings
): Partial<SceneNode> {
  if (sized.width === undefined && sized.height === undefined) return {}
  const geometry = resizedGeometryChanges(
    node,
    node,
    sized.width ?? node.width,
    sized.height ?? node.height
  )
  return bindings.strokeWeight ? omit(geometry, ['strokes']) : geometry
}

export function boundSizeChanges(
  graph: SceneGraph,
  node: SceneNode,
  sized: SizeChanges,
  bindings: VariableBindings,
  overridden: (field: SizeField) => boolean
): Partial<SceneNode> {
  const follower = lockedRatioFollower(graph, node, sized, overridden)
  return { ...follower, ...boundSizeGeometry(node, { ...sized, ...follower }, bindings) }
}
