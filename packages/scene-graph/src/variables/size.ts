import { omit } from 'es-toolkit/object'

import type { BoundSides } from '../bound-placement'
import { SIZE_FIELDS } from '../fields/geometry'
import type { SceneGraph } from '../graph'
import { hasInstanceOverride } from '../instances/enclosing-overrides'
import { enforcedAspectRatio, sizeKeepingAspectRatio } from '../layout/aspect-ratio'
import { layoutSizing, type LayoutSizingAxis } from '../layout/sizing'
import type { Size } from '../primitives'
import { resizedGeometryChanges } from '../resize'
import type { SceneNode } from '../types'
import type { VariableBindings } from './style-bindings'

export type SizeField = (typeof SIZE_FIELDS)[number]

/** Sizes a binding resolves come in 32-bit floats, as Figma stores them: differences below are noise. */
export const BOUND_SIZE_TOLERANCE = 1e-3

type SizeChanges = Pick<Partial<SceneNode>, SizeField>

const OTHER_SIZE_FIELD: Record<SizeField, SizeField> = { width: 'height', height: 'width' }
export const SIZE_AXIS: Record<SizeField, LayoutSizingAxis> = {
  width: 'HORIZONTAL',
  height: 'VERTICAL'
}

/**
 * The number a layer's width or height binding sets: none while the side is unbound, its instance
 * overrides it, or its variable resolves to no finite number.
 */
export function boundSizeValue(
  graph: SceneGraph,
  node: SceneNode,
  side: SizeField
): number | undefined {
  const variableId = node.boundVariables[side]
  if (!variableId || hasInstanceOverride(graph, node.id, side)) return undefined
  const value = graph.resolveNumberVariableForNode(node.id, variableId)
  return value !== undefined && Number.isFinite(value) ? value : undefined
}

export function isSizeField(field: string): field is SizeField {
  return field === 'width' || field === 'height'
}

function followsLockedRatio(
  graph: SceneGraph,
  node: SceneNode,
  field: SizeField,
  overridden: (field: SizeField) => boolean
): boolean {
  const follower = OTHER_SIZE_FIELD[field]
  return (
    enforcedAspectRatio(node) !== null &&
    !(follower in node.boundVariables) &&
    !overridden(follower) &&
    layoutSizing(graph, node, SIZE_AXIS[follower]) === 'FIXED'
  )
}

export function boundSides(
  graph: SceneGraph,
  node: SceneNode,
  sides: readonly SizeField[],
  sizes: readonly [before: Size, after: Size],
  overridden: (field: SizeField) => boolean
): BoundSides | null {
  if (sides.length === 0) {
    return null
  }
  const setsBoth = sides.length === SIZE_FIELDS.length
  const setsRatio = !setsBoth && followsLockedRatio(graph, node, sides[0], overridden)
  const ratio = enforcedAspectRatio(node)
  const keepsRatio = (size: Size) =>
    ratio !== null && Math.abs(size.width - size.height * ratio) < BOUND_SIZE_TOLERANCE
  return {
    width: setsRatio || sides.includes('width'),
    height: setsRatio || sides.includes('height'),
    keepRatio: setsBoth && sizes.every(keepsRatio)
  }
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
  if (!followsLockedRatio(graph, node, field, overridden)) {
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

/** A resize's changes without the path text strokes it scales, where a binding sets their weight. */
export function keepingBoundStrokeWeight(
  changes: Partial<SceneNode>,
  bindings: VariableBindings
): Partial<SceneNode> {
  return bindings.strokeWeight ? omit(changes, ['strokes']) : changes
}

/**
 * The paths and outlines a layer takes when a bound width or height in `sized` resizes it, scaled
 * as a resize scales them.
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
  return keepingBoundStrokeWeight(geometry, bindings)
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
