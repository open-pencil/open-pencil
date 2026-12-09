import { uniq } from 'es-toolkit/array'
import { pick } from 'es-toolkit/object'
import { isEqual } from 'es-toolkit/predicate'

import type { SceneGraph } from '../graph'
import type { SceneNode } from '../types'
import {
  resolvedNumericBindings,
  resolvedRunBindings,
  resolvesToNumber,
  resolvedValueBindings
} from '../variables/bindings'
import { boundSizeGeometry } from '../variables/size'
import {
  createStyleBindingLookup,
  effectiveBoundVariables,
  type TextStyleLookup
} from '../variables/style-bindings'

/**
 * A bound number the sync writes takes the value it resolves to where the copy sits, not the
 * one its component holds: an instance that sets another mode, or sits in one that does, shows
 * that mode's value, as Figma draws it. A field the sync leaves alone, such as one an instance
 * overrides, keeps its own value.
 */
export function resolveBoundNumbersInPlace(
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
export function resolveBoundValuesInPlace(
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
