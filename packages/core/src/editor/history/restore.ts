import { isEqual, isPlainObject } from 'es-toolkit'

import type { SceneGraph, SceneNode } from '@open-pencil/scene-graph'
import { withLiveComments } from '@open-pencil/scene-graph/comments'

import type { EditorContext } from '#core/editor/types'
import { computeAllLayouts } from '#core/layout'
import { restoredHuggedSize } from '#core/layout/apply'
import { reconcileVariableLayouts } from '#core/layout/variables'

import type { FieldChanges } from './diff'
import {
  markedLike,
  type ChildList,
  type DocumentChange,
  type DocumentSettings,
  type LayerUpdate,
  type SelectionChange,
  type StoredLayer
} from './document-change'
import { restoreRecords, type Side } from './records'

/** Keys of an object or a map, with its entries, so both merge the same way. */
function entriesOf(value: unknown): Map<unknown, unknown> | null {
  if (value instanceof Map) return value
  if (isPlainObject(value)) return new Map(Object.entries(value))
  return null
}

/** An empty object or map, as `value` is, or nothing for any other value. */
function emptyLike(value: unknown): unknown {
  if (value instanceof Map) return new Map()
  if (isPlainObject(value)) return {}
  return undefined
}

function isEmptyContainer(value: unknown): boolean {
  if (value instanceof Map) return value.size === 0
  return isPlainObject(value) && Object.keys(value).length === 0
}

/** A field's value on each side of an edit, and as it is now. */
interface FieldStates {
  live: unknown
  before: unknown
  after: unknown
}

/**
 * The value a field takes back on `side`: where both recorded sides and the live value are
 * objects or maps, only the keys the edit changed are written over the live value, and so on
 * down to an instance's claims, which are per layer and field; arrays as long as the live one
 * take back only the items the edit changed. So what someone else changed in the same field
 * meanwhile, such as another binding, another paint, or another layer's claim, stays. Otherwise
 * the recorded value, whole. With nothing changed meanwhile, the live value is the other side's,
 * and the result is the recorded value.
 */
function restoredField(states: FieldStates, side: Side, depth = 3): unknown {
  const { live, before, after } = states
  const value = side === 'before' ? before : after
  if (Array.isArray(before) && Array.isArray(after) && Array.isArray(live)) {
    return restoredItems(live, before, after, side)
  }
  const sameKind =
    live instanceof Map === before instanceof Map && before instanceof Map === after instanceof Map
  if (depth === 0 || !sameKind) return value
  const entries = { live: entriesOf(live), before: entriesOf(before), after: entriesOf(after) }
  if (!entries.live || !entries.before || !entries.after) return value
  const merged = restoredEntries(entries.live, entries.before, entries.after, side, depth)
  return live instanceof Map ? merged : Object.fromEntries(merged)
}

/** Items the edit changed, from `side`, over the live ones, when no list changed its length. */
function restoredItems(live: unknown[], before: unknown[], after: unknown[], side: Side) {
  const value = side === 'before' ? before : after
  if (before.length !== after.length || live.length !== before.length) return value
  return live.map((item, index) =>
    isEqual(before[index], after[index]) ? item : structuredClone(value[index])
  )
}

type Entries = Map<unknown, unknown>

function restoredEntries(
  live: Entries,
  before: Entries,
  after: Entries,
  side: Side,
  depth: number
): Entries {
  const recorded = side === 'before' ? before : after
  const merged = new Map(live)
  for (const key of new Set([...before.keys(), ...after.keys()])) {
    const had = before.has(key)
    const has = after.has(key)
    if (had === has && isEqual(before.get(key), after.get(key))) continue
    if (!merged.has(key)) {
      if (recorded.has(key)) merged.set(key, structuredClone(recorded.get(key)))
      continue
    }
    // An entry one side lacks is an empty one there, so an entry the edit added keeps what
    // someone else put in it since, less what the edit put there.
    const existing = had ? before.get(key) : after.get(key)
    const states = {
      live: merged.get(key),
      before: had ? before.get(key) : emptyLike(existing),
      after: has ? after.get(key) : emptyLike(existing)
    }
    const next = restoredField(states, side, depth - 1)
    const dropped = next === undefined || (!recorded.has(key) && isEmptyContainer(next))
    if (dropped) merged.delete(key)
    else merged.set(key, structuredClone(next))
  }
  return merged
}

/**
 * Gives a parent the children `list` holds in its order. A list that says which children the edit
 * placed moves only those and `broughtBack`, each after the nearest child before it in the list
 * that is in place, or first, leaving the rest where someone else may have moved them.
 */
function restoreChildList(
  graph: SceneGraph,
  { id, childIds, placed }: ChildList,
  broughtBack: ReadonlySet<string>
): void {
  if (!placed) {
    for (const [index, childId] of childIds.entries()) {
      if (graph.getNode(id)?.childIds[index] !== childId) graph.insertChildAt(childId, id, index)
    }
    return
  }
  const moving = new Set([...placed, ...broughtBack])
  for (const [index, childId] of childIds.entries()) {
    const live = graph.getNode(id)?.childIds ?? []
    if (!moving.has(childId) && live.includes(childId)) continue
    const others = live.filter((child) => child !== childId)
    const anchor = childIds.slice(0, index).findLast((child) => others.includes(child))
    const at = anchor === undefined ? 0 : others.indexOf(anchor) + 1
    if (live.indexOf(childId) !== at || graph.getNode(childId)?.parentId !== id) {
      graph.insertChildAt(childId, id, at)
    }
  }
}

/**
 * Puts the records `order` lists first, in its order, and the rest after them as they are. The
 * map is refilled rather than replaced, as views may hold it.
 */
function reorderRecords<T>(
  records: Map<string, T>,
  order: readonly string[],
  willChange: (id: string) => void
): void {
  const listed = order.filter((id) => records.has(id))
  const ordered = [...listed, ...[...records.keys()].filter((id) => !listed.includes(id))]
  if (isEqual(ordered, [...records.keys()])) return
  for (const id of ordered) willChange(id)
  const entries = ordered.flatMap((id) => {
    const record = records.get(id)
    return record === undefined ? [] : [[id, record] as const]
  })
  records.clear()
  for (const [id, record] of entries) records.set(id, record)
}

function restoreSettings(graph: SceneGraph, changes: FieldChanges<DocumentSettings>, side: Side) {
  const values = structuredClone(changes[side])
  if (values.colorSpace) graph.documentColorSpace = values.colorSpace
  if (values.libraries) {
    // Views may hold the map, so it is refilled rather than replaced.
    graph.enabledLibraries.clear()
    for (const binding of values.libraries) graph.enabledLibraries.set(binding.libraryId, binding)
  }
}

function withChanges<T extends object>(value: T, changes: FieldChanges<T> | null, side: Side): T {
  if (!changes) return value
  const result = { ...value, ...structuredClone(changes[side]) }
  for (const key of changes.absent[side]) Reflect.deleteProperty(result, key)
  return result
}

function restoreLayer(graph: SceneGraph, update: LayerUpdate, side: Side): void {
  const node = graph.getNode(update.id)
  if (!node) return
  const changes: Partial<SceneNode> = {}
  if (update.fields) {
    const { before, after } = update.fields
    for (const key of Object.keys(update.fields[side]) as (keyof SceneNode)[]) {
      Reflect.set(
        changes,
        key,
        restoredField({ live: node[key], before: before[key], after: after[key] }, side)
      )
    }
  }
  if (update.source || update.fig) {
    changes.source = {
      ...withChanges(node.source, update.source, side),
      fig: withChanges(node.source.fig, update.fig, side)
    }
  }
  if (node.id === graph.rootId) {
    if (changes.pluginData)
      changes.pluginData = withLiveComments(changes.pluginData, node.pluginData)
    if (changes.source) {
      changes.source.editedFields = markedLike(changes.source.editedFields, node)
    }
  }
  graph.restoreNodeProperties(update.id, changes, update.fields?.absent[side] ?? [])
}

/**
 * Moves the children of `removed` layers that are not removed with them, layers someone else put
 * there, to the nearest parent that stays, where the outermost removed layer was, keeping their
 * place on the canvas.
 */
function keepOthersLayers(graph: SceneGraph, removed: readonly StoredLayer[]): void {
  const removedIds = new Set(removed.map((node) => node.id))
  for (const { id } of removed) {
    const live = graph.getNode(id)
    if (!live) continue
    const others = live.childIds.filter((childId) => !removedIds.has(childId))
    if (others.length === 0) continue
    let outermost = live
    let holder = live.parentId ? graph.getNode(live.parentId) : undefined
    while (holder && removedIds.has(holder.id)) {
      outermost = holder
      holder = holder.parentId ? graph.getNode(holder.parentId) : undefined
    }
    if (!holder) continue
    for (const childId of others) {
      graph.reparentNode(childId, holder.id)
      graph.insertChildAt(childId, holder.id, holder.childIds.indexOf(outermost.id))
    }
  }
}

/**
 * Puts what an edit touched back as it was on one side of it. The graph must be as the other
 * side left it; what the edit did not touch is left alone, and so are comments. A graph that
 * holds only part of the document, such as one page, gets the part of the change it has room
 * for.
 */
export function applyDocumentChange(graph: SceneGraph, change: DocumentChange, side: Side): void {
  const restored = side === 'before' ? change.deleted : change.created
  const removed = side === 'before' ? change.created : change.deleted
  // A layer the step brings back whose id another layer took meanwhile cannot come back without
  // replacing that one, so nothing changes.
  for (const { id } of restored) {
    if (graph.getNode(id)) throw new Error(`Layer id collision ${id}: the step cannot be replayed`)
  }
  if (change.settings) restoreSettings(graph, change.settings, side)
  restoreRecords(graph.variableCollections, change.collections, side, (id) =>
    graph.willChangeCollection(id)
  )
  restoreRecords(graph.variables, change.variables, side, (id) => graph.willChangeVariable(id))
  if (change.collectionOrder) {
    reorderRecords(graph.variableCollections, change.collectionOrder[side], (id) =>
      graph.willChangeCollection(id)
    )
  }
  graph.preserveSourceMetadataDuring(() => {
    for (const node of restored) {
      const { parentId, childIds: _childIds, ...fields } = structuredClone(node)
      if (!parentId || !graph.getNode(parentId)) continue
      graph.createNode(node.type, parentId, { ...fields, childIds: [] })
    }
    // Parents come first, so a layer never moves under one of its own descendants.
    const broughtBack = new Set(restored.map(({ id }) => id))
    for (const list of change.children[side]) restoreChildList(graph, list, broughtBack)
    // Layers that survive have moved out of the removed ones by now, except ones the edit never
    // touched, such as a collaborator's put into an agent's frame: those move out here.
    keepOthersLayers(graph, removed)
    for (const node of removed) graph.deleteNode(node.id)
    for (const update of change.updated) {
      restoreLayer(graph, update, side)
      // A Hug frame's size comes back with the places layout gave its children for it, so the
      // next layout moves them from this size.
      const sized =
        update.fields && ('width' in update.fields[side] || 'height' in update.fields[side])
      const node = sized ? graph.getNode(update.id) : undefined
      if (node) restoredHuggedSize(node)
    }
  })
  graph.clearAbsPosCache()
}

/**
 * The variables whose values the step changes, as an edit of a value or a conversion of colors
 * does; adding, copying, or reordering variables changes none, so layers keep what they saved.
 */
function changedVariableIds(change: DocumentChange): string[] {
  return change.variables.flatMap(({ id, before, after }) =>
    before && after && !isEqual(before.valuesByMode, after.valuesByMode) ? [id] : []
  )
}

function selectedAfterReplay(
  ctx: EditorContext,
  selection: SelectionChange,
  side: Side
): Iterable<string> {
  if (selection === 'clear') return []
  if (selection === 'keep') return ctx.state.selectedIds
  return selection[side]
}

/**
 * Undoes or redoes an edit in the editor, whichever page is on screen. The selection on that page
 * follows `selection`.
 */
export function restoreDocumentChange(
  ctx: EditorContext,
  change: DocumentChange,
  side: Side,
  selection: SelectionChange = 'clear'
): void {
  const colorSpace = ctx.graph.documentColorSpace
  applyDocumentChange(ctx.graph, change, side)
  if (ctx.graph.documentColorSpace !== colorSpace) {
    ctx.emitEditorEvent('document:color-space-changed', ctx.graph.documentColorSpace)
  }
  if (change.settings && Object.hasOwn(change.settings.after, 'libraries')) {
    ctx.emitEditorEvent('document:libraries-changed')
  }
  const pageIds = new Set(change.pageIds)
  // Bound values follow their variables, so the page on screen is laid out again.
  if (change.variables.length > 0) pageIds.add(ctx.state.currentPageId)
  for (const pageId of pageIds) {
    if (ctx.graph.getNode(pageId)) computeAllLayouts(ctx.graph, pageId)
  }
  // Layers on any page bound to a variable whose value the step changed take its value on this
  // side, in whatever mode they are in now, as the edit's own refresh gave them.
  const variables = changedVariableIds(change)
  if (variables.length > 0) reconcileVariableLayouts(ctx.graph, { variables })
  if (pageIds.has(ctx.state.currentPageId)) {
    const selected = selectedAfterReplay(ctx, selection, side)
    ctx.setSelectedIds(new Set([...selected].filter((id) => ctx.graph.getNode(id))))
    ctx.state.hoveredNodeId = null
  }
  ctx.requestRender()
}
