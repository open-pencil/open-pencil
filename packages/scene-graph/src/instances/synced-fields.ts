// The fields a copy takes from the layer it copies, shared by instance creation, swap, and sync.
import { uniq } from 'es-toolkit/array'
import { pick } from 'es-toolkit/object'
import { isEqual } from 'es-toolkit/predicate'

import { copyEffects, copyFills, copyStrokes, copyStyleRuns } from '../copy'
import type { SceneGraph } from '../graph'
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
import { keepCopyBoundPaints } from '../variables/paints'
import { boundSizeChanges } from '../variables/size'
import {
  createStyleBindingLookup,
  effectiveBoundVariables,
  type TextStyleLookup
} from '../variables/style-bindings'
import { VALUE_BINDING_FIELDS, valueBindingResults } from '../variables/values'
import type { SyncedPlacement } from './content-size'
import { INSTANCE_SYNC_FIELDS, instanceFieldOwner } from './fields'
import { followPathLettering } from './path-lettering'
import { PLACEMENT_FIELDS, placedByConstraints } from './placement'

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

const SYNCED_FIELDS = INSTANCE_SYNC_FIELDS.filter((key) => key !== 'boundVariables').map((key) => ({
  key,
  owner: instanceFieldOwner(key),
  placement: PLACEMENT_FIELDS.has(key),
  position: key === 'x' || key === 'y'
}))

export interface SyncedFieldsInput {
  compParent: SceneNode
  instParent: SceneNode
  /** The component's coordinates in the copy's. */
  factor: number
  /** Fields the copy keeps: overridden, bound, or driven by a property. */
  skip: (key: string) => boolean
  sizesFromShownComponent?: readonly string[]
  /** The values its owner records for the copy, which it shows over the layer's. */
  recorded?: Partial<SceneNode>
}

/** The fields a copy takes from its component's layer, placed in the copy's parent. */
export function copySyncedFields(
  graph: SceneGraph,
  updates: Partial<SceneNode>,
  copy: SceneNode,
  source: SceneNode,
  {
    compParent,
    instParent,
    factor,
    skip,
    sizesFromShownComponent,
    recorded = {}
  }: SyncedFieldsInput
): SyncedPlacement {
  // In an auto layout flow the layout places the copy, as it placed the component's layer.
  const placedByLayout = instParent.layoutMode !== 'NONE' && source.layoutPositioning !== 'ABSOLUTE'
  const placed = placedByLayout
    ? source
    : placedByConstraints(graph, source, compParent, instParent, factor)
  for (const { key, owner, placement, position } of SYNCED_FIELDS) {
    if (placedByLayout && position) continue
    if (Object.hasOwn(recorded, key)) {
      if (!isEqual(copy[key], recorded[key])) Reflect.set(updates, key, recorded[key])
      continue
    }
    if (skip(key) || (owner && skip(owner))) continue
    const from = placement && !sizesFromShownComponent?.includes(key) ? placed : source
    // Most fields already match: comparing first spares cloning them for nothing.
    if (copy[key] === from[key] || isEqual(copy[key], from[key])) {
      continue
    }
    copyProp(updates, from, key)
  }
  // New paints bring their style link, unless the copy keeps a style of its own.
  if (updates.fills) updates.fillStyleId = followedStyle(recorded, skip, copy, source)
  return { placed, x: !placedByLayout && !skip('x'), y: !placedByLayout && !skip('y') }
}

/** The fill style new paints bring: the one recorded, the copy's own, or the layer's. */
function followedStyle(
  recorded: Partial<SceneNode>,
  skip: (key: string) => boolean,
  copy: SceneNode,
  source: SceneNode
): SceneNode['fillStyleId'] | undefined {
  if (Object.hasOwn(recorded, 'fillStyleId')) return recorded.fillStyleId
  return skip('fillStyleId') ? copy.fillStyleId : source.fillStyleId
}

export interface ResolvedProps {
  readonly resolved: Partial<SceneNode>
}

export function resolveSyncedBindings(
  graph: SceneGraph,
  target: SceneNode,
  updates: Partial<SceneNode>,
  kept: (field: string) => boolean,
  /** The component's layer, whose optical size a copy of the same family takes. */
  source?: SceneNode
): ResolvedProps {
  // Read before either resolver, which gives the copy its new modes to resolve in.
  const synced = syncedBindings(graph, target, updates)
  resolveBoundNumbersInPlace(graph, target, updates, kept, synced)
  resolveBoundValuesInPlace(graph, target, updates, kept, synced)
  if (source) keepBoundFaceWhole(graph, target, updates, kept, synced, source)
  return { resolved: updates }
}

export function updateSyncedProps(
  graph: SceneGraph,
  target: SceneNode,
  { resolved: updates }: ResolvedProps,
  /** A field the copy keeps as its own, which the sync leaves as it is. */
  kept: (field: string) => boolean = () => false,
  /** The component's layer, whose letters a text on a path takes while it looks the same. */
  source?: SceneNode
): void {
  if (updates.fills || updates.strokes || updates.boundVariables) {
    applySyncedModes(graph, target, updates)
    keepCopyBoundPaints(graph, target, updates)
  }
  // After the copy's own bound paints, which can bring its strokes into the write.
  applySyncedStrokeLines(target, updates, kept)
  // Once the copy's words, style, and strokes are its own: a variable can resolve otherwise here.
  if (source) followPathLettering(updates, target, source)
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
    const shown = updates[field] ?? target[field]
    // A field the copy overrides holds for every stroke; the component's own values keep its
    // strokes' differences unless a binding resolved the first one apart.
    const differs = own
      ? strokes.some((stroke) => !isEqual(shown, strokeLine(stroke, key)))
      : !isEqual(shown, strokeLine(first, key))
    if (!differs) continue
    Reflect.set(lines, key, shown)
    set = true
  }
  if (set) updates.strokes = withStrokeLines(strokes, lines)
}

interface SyncedBindings {
  styles: TextStyleLookup
  /** The bindings the copy follows once the sync has written its updates. */
  bound: ReturnType<typeof effectiveBoundVariables>
  /** Fields whose own binding the sync changes; they keep an equal value only in the same mode. */
  rebound: string[]
  /** Whether another text style, or other modes, can change what every binding resolves to. */
  reresolves: boolean
}

function syncedBindings(
  graph: SceneGraph,
  target: SceneNode,
  updates: Partial<SceneNode>
): SyncedBindings {
  const boundVariables = updates.boundVariables ?? target.boundVariables
  const textStyleId = updates.textStyleId === undefined ? target.textStyleId : updates.textStyleId
  const styles = styleBindingsOf(graph)
  return {
    styles,
    bound: effectiveBoundVariables({ type: target.type, textStyleId, boundVariables }, styles),
    rebound: changedBindings(target.boundVariables, boundVariables),
    reresolves: changesModes(target, updates) || textStyleId !== target.textStyleId
  }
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
  kept: (field: string) => boolean,
  { styles, bound, rebound, reresolves }: SyncedBindings
): void {
  const reresolved = reresolves ? Object.keys(bound) : []
  const synced = uniq([...Object.keys(updates), ...rebound, ...reresolved]).filter(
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
  Object.assign(updates, resolved, boundSizeChanges(graph, copied, resolved, bound, kept))
}

/**
 * Bound text, visibility and faces the sync writes, or whose binding it changes, take the value they
 * resolve to where the copy sits, as bound numbers do, rather than the one the component holds
 * in its own mode.
 */
function resolveBoundValuesInPlace(
  graph: SceneGraph,
  target: SceneNode,
  updates: Partial<SceneNode>,
  kept: (field: string) => boolean,
  { styles, bound, rebound, reresolves }: SyncedBindings
): void {
  const synced = VALUE_BINDING_FIELDS.filter(
    (field) =>
      (reresolves || updates[field] !== undefined || rebound.includes(field)) &&
      bound[field] &&
      !kept(field)
  )
  if (synced.length === 0) return
  applySyncedModes(graph, target, updates)
  const resolved = resolvedValueBindings(graph, { ...target, ...updates }, styles)
  Object.assign(updates, pick(resolved, valueBindingResults(synced)))
}

/**
 * A copy that keeps a font family or style bound to a variable takes the rest of the face from its
 * layer, though the binding in effect gives it too: the weight and slant its style names, and the
 * optical size of a family other than the layer's. Other modes change the whole face. A binding
 * that names no style, such as one of a weight, leaves the face as the layer has it.
 */
function keepBoundFaceWhole(
  graph: SceneGraph,
  target: SceneNode,
  updates: Partial<SceneNode>,
  kept: (field: string) => boolean,
  { styles, bound, reresolves }: SyncedBindings,
  source: SceneNode
): void {
  const own = (['fontFamily', 'fontStyle'] as const).filter((field) => bound[field] && kept(field))
  const taken = valueBindingResults(own).filter((field) =>
    own.some((name) => name === field)
      ? reresolves
      : !kept(field) && (reresolves || updates[field] !== undefined)
  )
  if (taken.length === 0) return
  applySyncedModes(graph, target, updates)
  // Without the names it holds, the face resolves whole even when they stay the same.
  const unnamed = { ...target, ...updates, fontFamily: '', fontStyle: '' }
  const face = resolvedValueBindings(graph, unnamed, styles)
  if (face.fontFamily === source.fontFamily)
    face.opticalSizeFromFontSize = source.opticalSizeFromFontSize
  Object.assign(updates, pick(face, taken))
}

/** Whether the sync sets the copy other modes, which every binding it keeps resolves in. */
function changesModes(target: SceneNode, updates: Partial<SceneNode>): boolean {
  return (
    updates.variableModes !== undefined && !isEqual(updates.variableModes, target.variableModes)
  )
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

export function styleBindingsOf(graph: SceneGraph): TextStyleLookup {
  return styleBindingsDuringSync.get(graph) ?? createStyleBindingLookup(graph)
}

/** The modes the copy takes in this sync decide what its bindings resolve to. */
function applySyncedModes(graph: SceneGraph, target: SceneNode, updates: Partial<SceneNode>): void {
  if (updates.variableModes && !isEqual(updates.variableModes, target.variableModes))
    graph.updateNode(target.id, { variableModes: updates.variableModes })
}
