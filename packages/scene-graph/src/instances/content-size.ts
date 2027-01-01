import { isEqual } from 'es-toolkit/predicate'

import { resizedChildRect } from '../constraints'
import { TEXT_METRIC_FIELDS, TEXT_SHAPING_FIELDS } from '../fields/text'
import type { SceneGraph } from '../graph'
import { layoutSizingInParent, type LayoutSizingAxis } from '../layout/sizing'
import type { Rect } from '../primitives'
import type { SceneNode } from '../types'

/**
 * The axes along which a copy sizes itself to its own content rather than to its component,
 * judged by the state the copy is about to have.
 */
function contentSizedAxes(
  graph: SceneGraph,
  current: SceneNode,
  source: SceneNode,
  updates: Partial<SceneNode>
): { width: boolean; height: boolean } {
  const copy: SceneNode = { ...current, ...updates }
  const parent = copy.parentId ? graph.getNode(copy.parentId) : undefined
  const ownText =
    copy.type === 'TEXT' &&
    TEXT_SHAPING_FIELDS.some((field) => !isEqual(copy[field], source[field]))
  const laidOut = (axis: LayoutSizingAxis) => {
    const sizing = layoutSizingInParent(parent, copy, axis)
    // A fill axis belongs to the placed parent, even when the characters match.
    if (sizing === 'FILL') return true
    if (copy.type !== 'TEXT') return sizing === 'HUG'
    // Text can resize to its content even outside auto layout, where sizing reports FIXED.
    return (
      ownText &&
      (copy.textAutoResize === 'WIDTH_AND_HEIGHT' ||
        (axis === 'VERTICAL' && copy.textAutoResize === 'HEIGHT'))
    )
  }
  return { width: laidOut('HORIZONTAL'), height: laidOut('VERTICAL') }
}

/**
 * Keeps a copy's own size along the axes it sizes to its own content, as Figma sizes a badge to
 * its count and the layers it shows rather than to the component's placeholder. Layout measures
 * those axes; the component's size there would be stale.
 */
/** Where synchronization placed a copy, and on which axes the copy keeps that place itself. */
export interface SyncedPlacement {
  placed: Rect
  x: boolean
  y: boolean
}

export function keepOwnContentSize(
  graph: SceneGraph,
  updates: Partial<SceneNode>,
  copy: SceneNode,
  source: SceneNode,
  placement?: SyncedPlacement
): void {
  const axes = contentSizedAxes(graph, copy, source, updates)
  if (axes.width) Reflect.deleteProperty(updates, 'width')
  if (axes.height) Reflect.deleteProperty(updates, 'height')
  if (!placement) return // An instance root keeps its own position.
  const final = { ...copy, ...updates }
  const anchored = resizedChildRect(
    placement.placed,
    final,
    final.horizontalConstraint,
    final.verticalConstraint
  )
  if (placement.x && final.width !== placement.placed.width) updates.x = anchored.x
  if (placement.y && final.height !== placement.placed.height) updates.y = anchored.y
}

/**
 * Drops the size a text copy kept from the file once a metric reaches it from the component, so
 * layout measures its characters again instead of trusting the size Figma saved for the old style.
 */
export function remeasureChangedText(updates: Partial<SceneNode>, copy: SceneNode): void {
  if (copy.type !== 'TEXT' || !copy.derivedLayout) return
  const remeasured = TEXT_METRIC_FIELDS.some(
    (field) => field in updates && !isEqual(updates[field], copy[field])
  )
  if (remeasured) updates.derivedLayout = null
}
