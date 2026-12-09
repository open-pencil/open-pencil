// Child cloning and property synchronization shared by instance creation, swap, and sync.
import { uniq } from 'es-toolkit/array'
import { pick } from 'es-toolkit/object'
import { isEqual } from 'es-toolkit/predicate'

import { cloneNodeProps, copyEffects, copyFills, copyStrokes, copyStyleRuns } from '../copy'
import type { NodeCloneMode } from '../copy'
import type { SceneGraph } from '../graph'
import { scaleNodeChanges } from '../scaling/node'
import { ownsSlotContent, slotPropertyId } from '../slots/frames'
import {
  STROKE_LINE_FIELDS,
  STROKE_LINE_KEYS,
  strokeLine,
  type StrokeLines,
  withStrokeLines
} from '../strokes'
import type { SceneNode } from '../types'
import {
  resolvedNumericBindings,
  resolvedRunBindings,
  resolvesToNumber,
  resolvedValueBindings
} from '../variables/bindings'
import {
  applyBoundPaintColorsIn,
  copyAppliedBoundPaints,
  keepCopyBoundPaints
} from '../variables/paints'
import { boundSizeGeometry } from '../variables/size'
import {
  createStyleBindingLookup,
  effectiveBoundVariables,
  type TextStyleLookup
} from '../variables/style-bindings'
import { scaleVariableBindingUnits } from '../variables/units'
import { applyEnclosingAssignments, assignedFieldValues, propertyDrivenFields } from './assignments'
import { syncedContentMarks } from './content-marks'
import { keepOwnContentSize, remeasureChangedText, type SyncedPlacement } from './content-size'
import {
  createInstanceSyncContext,
  hasUnplacedCopiesBelow,
  restoreRemovedCopy,
  unplacedCopy,
  type InstanceSyncContext
} from './copies'
import { INSTANCE_SYNC_FIELD_OWNERS, INSTANCE_SYNC_FIELDS } from './fields'
import { sourceWithEffectiveFill } from './main-component'
import { matchFallbackChildren, matchLinkedChildren } from './matching'
import {
  copiedComponentLayerId,
  hasInstanceOverride as hasNodeInstanceOverride,
  type InstanceOverrideState
} from './overrides'
import { fitCopiedGroup, PLACEMENT_FIELDS, placedByConstraints } from './placement'
import {
  childBindingProtection,
  isProtectedSyncField,
  NOTHING_PROTECTED,
  syncBindingFields
} from './protection'
import { sourceWithEffectiveModes } from './swapped-modes'
import { followVectorGeometry } from './vector-geometry'

function setSceneProp<K extends keyof SceneNode>(
  target: Partial<SceneNode>,
  key: K,
  value: SceneNode[K]
): void {
  target[key] = value
}

export function copyProp(
  target: Partial<SceneNode> | SceneNode,
  source: SceneNode,
  key: keyof SceneNode
): void {
  if (key === 'fills') {
    setSceneProp(target, key, copyFills(source.fills))
  } else if (key === 'strokes') {
    setSceneProp(target, key, copyStrokes(source.strokes))
  } else if (key === 'effects') {
    setSceneProp(target, key, copyEffects(source.effects))
  } else if (key === 'styleRuns') {
    setSceneProp(target, key, copyStyleRuns(source.styleRuns))
  } else if (key === 'boundVariables') {
    // Shallow copy the binding map — values are variable IDs (strings), not objects
    setSceneProp(target, key, { ...source.boundVariables })
    setSceneProp(target, 'variableBindingScales', { ...source.variableBindingScales })
  } else if (key === 'variableModes') {
    setSceneProp(target, key, { ...source.variableModes })
  } else if (key === 'gridPosition') {
    // Shallow copy the grid position object — all fields are primitives
    setSceneProp(target, key, source.gridPosition ? { ...source.gridPosition } : null)
  } else if (key === 'targetAspectRatio') {
    setSceneProp(target, key, source.targetAspectRatio ? { ...source.targetAspectRatio } : null)
  } else if (key === 'booleanOperation') {
    setSceneProp(target, key, source.booleanOperation ?? 'UNION')
  } else {
    const value = source[key]
    setSceneProp(target, key, Array.isArray(value) ? structuredClone(value) : value)
  }
}

export function sourceInTargetCoordinates(source: SceneNode, targetScale: number): SceneNode {
  const factor = targetScale / source.componentScale
  if (!Number.isFinite(factor) || factor <= 0) throw new Error('Invalid component coordinate scale')
  if (factor === 1) return source
  return {
    ...source,
    ...scaleNodeChanges(source, factor, true),
    ...scaleVariableBindingUnits(source, factor)
  }
}

const SYNCED_FIELDS = INSTANCE_SYNC_FIELDS.filter((key) => key !== 'boundVariables').map((key) => ({
  key,
  owner: INSTANCE_SYNC_FIELD_OWNERS[key],
  placement: PLACEMENT_FIELDS.has(key),
  position: key === 'x' || key === 'y'
}))

interface SyncedFieldsInput {
  compParent: SceneNode
  instParent: SceneNode
  /** The component's coordinates in the copy's. */
  factor: number
  /** Fields the copy keeps: overridden, bound, or driven by a property. */
  skip: (key: string) => boolean
}

/** The fields a copy takes from its component's layer, placed in the copy's parent. */
function copySyncedFields(
  graph: SceneGraph,
  updates: Partial<SceneNode>,
  copy: SceneNode,
  source: SceneNode,
  { compParent, instParent, factor, skip }: SyncedFieldsInput
): SyncedPlacement {
  // In an auto layout flow the layout places the copy, as it placed the component's layer.
  const placedByLayout = instParent.layoutMode !== 'NONE' && source.layoutPositioning !== 'ABSOLUTE'
  const placed = placedByLayout
    ? source
    : placedByConstraints(graph, source, compParent, instParent, factor)
  for (const { key, owner, placement, position } of SYNCED_FIELDS) {
    if ((placedByLayout && position) || skip(key) || (owner && skip(owner))) {
      continue
    }
    const from = placement ? placed : source
    // Most fields already match: comparing first spares cloning them for nothing.
    if (copy[key] === from[key] || isEqual(copy[key], from[key])) {
      continue
    }
    copyProp(updates, from, key)
  }
  // New paints bring their style link, unless the copy keeps a style of its own.
  if (updates.fills)
    updates.fillStyleId = skip('fillStyleId') ? copy.fillStyleId : source.fillStyleId
  remeasureChangedText(updates, copy)
  return { placed, x: !placedByLayout && !skip('x'), y: !placedByLayout && !skip('y') }
}

export function updateSyncedProps(
  graph: SceneGraph,
  target: SceneNode,
  updates: Partial<SceneNode>,
  /** A field the copy keeps as its own, which the sync leaves as it is. */
  kept: (field: string) => boolean = () => false
): void {
  resolveBoundNumbersInPlace(graph, target, updates, kept)
  resolveBoundValuesInPlace(graph, target, updates, kept)
  if (updates.fills || updates.strokes || updates.boundVariables) {
    applySyncedModes(graph, target, updates)
    keepCopyBoundPaints(graph, target, updates)
  }
  // After the copy's own bound paints, which can bring its strokes into the write.
  applySyncedStrokeLines(target, updates, kept)
  let changed: Partial<SceneNode> | undefined
  for (const key of Object.keys(updates)) {
    const current = target[key as keyof SceneNode]
    const value = updates[key as keyof SceneNode]
    if (current !== value && !isEqual(current, value)) {
      changed ??= {}
      Reflect.set(changed, key, value)
    }
  }
  if (!changed) {
    return
  }
  if (changed.fills && updates.fillStyleId !== undefined) {
    changed.fillStyleId = updates.fillStyleId
  }
  graph.updateNode(target.id, changed)
}

/**
 * Strokes a sync or swap gives a copy draw with the copy's own line fields: the weight,
 * alignment, cap, join, or dash it overrides, and a bound weight resolved in its modes. Figma
 * keeps a stroke weight override when the component's color changes (live).
 */
export function applySyncedStrokeLines(
  target: SceneNode,
  updates: Partial<SceneNode>,
  kept: (field: string) => boolean
): void {
  const strokes = updates.strokes
  const first = strokes?.at(0)
  if (!strokes || !first) return
  const lines: StrokeLines = {}
  let set = false
  for (const key of STROKE_LINE_KEYS) {
    const field = STROKE_LINE_FIELDS[key]
    const own = kept(field)
    const value = own ? target[field] : updates[field]
    if (value === undefined) continue
    // A field the copy overrides holds for every stroke; the component's own values keep its
    // strokes' differences unless a binding resolved the first one apart.
    const differs = own
      ? strokes.some((stroke) => !isEqual(value, strokeLine(stroke, key)))
      : !isEqual(value, strokeLine(first, key))
    if (!differs) continue
    Reflect.set(lines, key, value)
    set = true
  }
  if (set) updates.strokes = withStrokeLines(strokes, lines)
}

/**
 * A bound number the sync writes takes the value it resolves to where the copy sits, not the
 * one its component holds: an instance that sets another mode, or sits in one that does, shows
 * that mode's value, as Figma draws it. A field the sync leaves alone, such as one an instance
 * overrides, keeps its own value.
 */
function resolveBoundNumbersInPlace(
  graph: SceneGraph,
  target: SceneNode,
  updates: Partial<SceneNode>,
  kept: (field: string) => boolean
): void {
  const own = updates.boundVariables ?? target.boundVariables
  // The fields the sync writes, and the ones whose binding it changes, which keep an equal value
  // only in the component's mode.
  const rebound = updates.boundVariables ? changedBindings(target.boundVariables, own) : []
  const styles = styleBindingsOf(graph)
  const textStyleId = updates.textStyleId === undefined ? target.textStyleId : updates.textStyleId
  const bound = effectiveBoundVariables(
    { type: target.type, textStyleId, boundVariables: own },
    styles
  )
  const restyled = textStyleId !== target.textStyleId ? Object.keys(bound) : []
  const synced = uniq([...Object.keys(updates), ...rebound, ...restyled]).filter(
    (field) => resolvesToNumber(field) && bound[field] && !kept(field)
  )
  resolveSyncedRunsInPlace(graph, target, updates, styles)
  if (synced.length === 0) return
  applySyncedModes(graph, target, updates)
  const copied = { ...target, ...updates }
  const resolved = pick(
    resolvedNumericBindings(graph, copied, styles),
    synced as (keyof SceneNode)[]
  )
  // The component's paths arrive at its size, so a bound size resolved here scales them.
  Object.assign(updates, resolved, boundSizeGeometry(copied, resolved, bound))
}

/**
 * Bound text and visibility the sync writes, or whose binding it changes, take the value they
 * resolve to where the copy sits, as bound numbers do, rather than the one the component holds
 * in its own mode.
 */
function resolveBoundValuesInPlace(
  graph: SceneGraph,
  target: SceneNode,
  updates: Partial<SceneNode>,
  kept: (field: string) => boolean
): void {
  const bound = updates.boundVariables ?? target.boundVariables
  const rebound = updates.boundVariables ? changedBindings(target.boundVariables, bound) : []
  const synced = (['text', 'visible'] as const).filter(
    (field) =>
      (updates[field] !== undefined || rebound.includes(field)) && bound[field] && !kept(field)
  )
  if (synced.length === 0) return
  applySyncedModes(graph, target, updates)
  const resolved = resolvedValueBindings(graph, { ...target, ...updates })
  Object.assign(updates, pick(resolved, synced))
}

function changedBindings(before: Record<string, string>, after: Record<string, string>): string[] {
  return uniq([...Object.keys(before), ...Object.keys(after)]).filter(
    (field) => before[field] !== after[field]
  )
}

function resolveSyncedRunsInPlace(
  graph: SceneGraph,
  target: SceneNode,
  updates: Partial<SceneNode>,
  styles: TextStyleLookup
): void {
  if (!updates.styleRuns) {
    return
  }
  applySyncedModes(graph, target, updates)
  const copy = {
    id: target.id,
    styleRuns: updates.styleRuns,
    componentScale: updates.componentScale ?? target.componentScale
  }
  Object.assign(updates, resolvedRunBindings(graph, copy, styles))
}

const styleBindingsDuringSync = new WeakMap<SceneGraph, TextStyleLookup>()

export function withSyncedStyleBindings(graph: SceneGraph, sync: () => void): void {
  if (styleBindingsDuringSync.has(graph)) {
    sync()
    return
  }
  styleBindingsDuringSync.set(graph, createStyleBindingLookup(graph))
  try {
    sync()
  } finally {
    styleBindingsDuringSync.delete(graph)
  }
}

function styleBindingsOf(graph: SceneGraph): TextStyleLookup {
  return styleBindingsDuringSync.get(graph) ?? createStyleBindingLookup(graph)
}

/** The modes the copy takes in this sync decide what its bindings resolve to. */
export function applySyncedModes(
  graph: SceneGraph,
  target: SceneNode,
  updates: Partial<SceneNode>
): void {
  if (updates.variableModes && !isEqual(updates.variableModes, target.variableModes))
    graph.updateNode(target.id, { variableModes: updates.variableModes })
}

export function cloneChildInCoordinates(
  graph: SceneGraph,
  src: SceneNode,
  sourceParent: SceneNode,
  targetParent: SceneNode,
  mode: NodeCloneMode = 'deep'
): SceneNode {
  const componentScale =
    (src.componentScale * targetParent.componentScale) / sourceParent.componentScale
  const clone = graph.createNode(src.type, targetParent.id, {
    ...cloneNodeProps(sourceInTargetCoordinates(src, componentScale), src.id, mode),
    componentScale
  })
  copyAppliedBoundPaints(src, clone)
  return clone
}

export function cloneChildrenWithMapping(
  graph: SceneGraph,
  sourceParentId: string,
  destParentId: string,
  mode: NodeCloneMode = 'deep'
): void {
  // A cyclic component, such as an instance of an ancestor, would clone itself without end.
  if (sourceParentId === destParentId || graph.isDescendant(destParentId, sourceParentId)) return

  const sourceParent = graph.nodes.get(sourceParentId)
  const targetParent = graph.nodes.get(destParentId)
  if (!sourceParent || !targetParent) return

  for (const childId of sourceParent.childIds) {
    const src = graph.nodes.get(childId)
    if (!src) continue

    const clone = cloneChildInCoordinates(graph, src, sourceParent, targetParent, mode)

    if (src.childIds.length > 0) {
      cloneChildrenWithMapping(graph, childId, clone.id, mode)
    }
  }
}

function sortInstanceChildren(
  graph: SceneGraph,
  instParent: SceneNode,
  instParentId: string,
  compChildOrder: string[],
  overrides: InstanceOverrideState
): void {
  const orderMap = new Map<string, number>()
  for (let i = 0; i < compChildOrder.length; i++) orderMap.set(compChildOrder[i], i)

  const ranks = new Map<string, number>()
  for (let index = 0; index < instParent.childIds.length; index++) {
    const childId = instParent.childIds[index]
    const node = graph.nodes.get(childId)
    const mapped = node && copiedComponentLayerId(overrides, instParentId, node)
    const componentIndex = mapped ? orderMap.get(mapped) : undefined
    ranks.set(childId, componentIndex ?? compChildOrder.length + index)
  }
  const sorted = instParent.childIds.toSorted(
    (left, right) => (ranks.get(left) ?? 0) - (ranks.get(right) ?? 0)
  )
  // Move through the graph so the reorder is reported, as collaboration syncs it.
  sorted.forEach((childId, index) => {
    if (instParent.childIds[index] !== childId) graph.insertChildAt(childId, instParentId, index)
  })
}

export interface MatchedCopy {
  compParent: SceneNode
  instParent: SceneNode
  compChild: SceneNode
  instChild: SceneNode
}

export interface CopyRelink {
  linkedLayerId?: string
  keepModes?: (source: SceneNode) => SceneNode
}

const SOURCE_MODES = (source: SceneNode) => source

export function syncCopy(
  graph: SceneGraph,
  { compParent, instParent, compChild, instChild }: MatchedCopy,
  protectedField: (field: string) => boolean,
  { linkedLayerId, keepModes = SOURCE_MODES }: CopyRelink = {}
): boolean {
  const driven = propertyDrivenFields(graph, instChild, compChild)
  const kept =
    driven.size === 0 && protectedField === NOTHING_PROTECTED
      ? NOTHING_PROTECTED
      : (key: string) => driven.has(key) || isProtectedSyncField(instChild, key, protectedField)
  const componentScale =
    (compChild.componentScale * instParent.componentScale) / compParent.componentScale
  const effectiveSource =
    linkedLayerId !== undefined
      ? compChild
      : sourceWithEffectiveModes(
          graph,
          sourceWithEffectiveFill(graph, compChild, instChild),
          instChild
        )
  const source = sourceInTargetCoordinates(keepModes(effectiveSource), componentScale)
  // Which properties a layer serves is the component's to say; a slot or exposed layer
  // created on the component becomes one in every instance.
  const updates: Partial<SceneNode> = {}
  if (instChild.componentScale !== componentScale) {
    updates.componentScale = componentScale
  }
  if (!isEqual(instChild.componentPropertyReferences, compChild.componentPropertyReferences)) {
    updates.componentPropertyReferences = structuredClone(compChild.componentPropertyReferences)
  }
  if (linkedLayerId !== undefined) {
    updates.componentId = linkedLayerId
  }
  syncBindingFields(instChild, source, updates, protectedField)
  const placement = copySyncedFields(graph, updates, instChild, source, {
    compParent,
    instParent,
    factor: componentScale / compChild.componentScale,
    skip: kept
  })
  // So are the marks only plugin data keeps, such as its icon or what it is in a listing, as the
  // paints they belong to follow. A swapped copy shows another component, so keeps its own.
  const pluginData = syncedContentMarks({
    copy: instChild,
    layer: compChild,
    synced: {
      fills: updates.fills ?? instChild.fills,
      strokes: updates.strokes ?? instChild.strokes,
      effects: updates.effects ?? instChild.effects
    },
    kept,
    swapped: effectiveSource !== compChild
  })
  if (pluginData) updates.pluginData = pluginData
  Object.assign(updates, assignedFieldValues(graph, instChild, compChild))
  keepOwnContentSize(graph, updates, instChild, source, placement)
  // The path is drawn at the size the copy ends up with, which content sizing can keep as its own.
  followVectorGeometry(updates, instChild, source)
  updateSyncedProps(graph, instChild, updates, kept)
  return placement.placed !== source
}

/** True when syncing `compParentId` into `instParentId` would form a cycle. */
function isCyclicSync(graph: SceneGraph, compParentId: string, instParentId: string): boolean {
  return compParentId === instParentId || graph.isDescendant(instParentId, compParentId)
}

/**
 * Pass 3 of a sync: bring along the copy of a layer moved here inside the component, bring back
 * one the sync removed when its layer returns, or clone a layer the instance has no copy of. A
 * clone takes its own subtree unless copies the instance has belong in it, which the recursion
 * moves in instead. Children left unmatched are the sync's to remove once it finishes.
 */
function placeMissingChildren(
  graph: SceneGraph,
  compParent: SceneNode,
  instParent: SceneNode,
  instChildMap: Map<string, SceneNode>,
  usedInstChildIds: Set<string>,
  context: InstanceSyncContext
): void {
  for (const child of instChildMap.values()) context.matched.add(child.id)

  for (const compChildId of compParent.childIds) {
    if (instChildMap.has(compChildId)) continue
    const moved =
      unplacedCopy(graph, context, compChildId, instParent.id) ??
      restoreRemovedCopy(graph, context, compChildId, instParent.id)
    if (moved) {
      graph.insertChildAt(moved.id, instParent.id, instParent.childIds.length)
      instChildMap.set(compChildId, moved)
      usedInstChildIds.add(moved.id)
      context.matched.add(moved.id)
      continue
    }
    const src = graph.nodes.get(compChildId)
    if (!src) continue
    const clone = cloneChildInCoordinates(graph, src, compParent, instParent)
    if (src.childIds.length > 0 && !hasUnplacedCopiesBelow(graph, context, compChildId)) {
      cloneChildrenWithMapping(graph, compChildId, clone.id)
    }
    applyEnclosingAssignments(graph, clone)
    applyBoundPaintColorsIn(graph, clone.id)
    instChildMap.set(compChildId, clone)
    usedInstChildIds.add(clone.id)
    context.matched.add(clone.id)
  }
  for (const childId of instParent.childIds) {
    if (!usedInstChildIds.has(childId)) context.leftovers.add(childId)
  }
}

export function syncChildren(
  graph: SceneGraph,
  compParentId: string,
  instParentId: string,
  overrides: InstanceOverrideState,
  context: InstanceSyncContext = createInstanceSyncContext(instParentId, overrides)
): boolean {
  // An instance inside its own component would clone the component into itself without end.
  if (isCyclicSync(graph, compParentId, instParentId)) return false

  const compParent = graph.nodes.get(compParentId)
  const instParent = graph.nodes.get(instParentId)
  if (!compParent || !instParent) return false

  const instChildMap = new Map<string, SceneNode>()
  const usedInstChildIds = new Set<string>()
  const compChildIdSet = new Set(compParent.childIds)

  // Pass 1: Direct matching via sourceComponentId or componentId
  matchLinkedChildren(
    graph,
    instParent,
    instParentId,
    overrides,
    compChildIdSet,
    instChildMap,
    usedInstChildIds
  )

  // Pass 2: Fallback matching for unmatched children (e.g. from Figma imports)
  matchFallbackChildren(
    graph,
    compParent,
    instParent,
    instParentId,
    context,
    instChildMap,
    usedInstChildIds
  )

  placeMissingChildren(graph, compParent, instParent, instChildMap, usedInstChildIds, context)

  // Pass 4: Synchronize properties and recurse
  let constrained = false
  for (const compChildId of compParent.childIds) {
    const compChild = graph.nodes.get(compChildId)
    const instChild = instChildMap.get(compChildId)
    if (!compChild || !instChild) continue

    const match = { compParent, instParent, compChild, instChild }
    const protection = childBindingProtection(graph, instChild, overrides)
    // True when its constraints placed the copy elsewhere than the component's layer.
    if (syncCopy(graph, match, protection)) constrained = true
    if (
      // A copy of an empty layer can still hold a copy of a layer from elsewhere, which goes.
      (compChild.childIds.length > 0 || instChild.childIds.length > 0) &&
      !hasNodeInstanceOverride(overrides, instParentId, instChild.id, 'componentId') &&
      // The component's frame is the authority on which slot this is; instance copies of
      // its bindings are not synced.
      !ownsSlotContent(graph, instChild, slotPropertyId(compChild))
    ) {
      if (syncChildren(graph, compChildId, instChild.id, overrides, context)) constrained = true
    }
  }

  // Pass 5: Sort instance children to match component child order
  sortInstanceChildren(graph, instParent, instParentId, compParent.childIds, overrides)
  // A group fits layers its constraints moved; else it keeps the component's box, as a boolean must.
  if (constrained) fitCopiedGroup(graph, instParentId)
  return constrained
}
