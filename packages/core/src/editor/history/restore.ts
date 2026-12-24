import { isEqual, isPlainObject, uniq } from 'es-toolkit'

import type {
  EnabledLibraryBinding,
  PluginDataEntry,
  SceneGraph,
  SceneNode
} from '@open-pencil/scene-graph'
import { withLiveComments } from '@open-pencil/scene-graph/comments'
import { keepUsedMainComponents } from '@open-pencil/scene-graph/instances'
import {
  OPEN_PENCIL_PLUGIN_DATA,
  readPluginData,
  withPluginData
} from '@open-pencil/scene-graph/plugin-data'

import { orderCanvases } from '#core/editor/pages/folders'
import type { EditorContext } from '#core/editor/types'
import { setDefaultPageBackground } from '#core/figma-api/page-backgrounds'
import { abandonFigPageLoad } from '#core/kiwi/fig/population/client'
import { computeAllLayouts } from '#core/layout'
import { restoredHuggedSize } from '#core/layout/apply'
import { reconcileVariableLayouts } from '#core/layout/variables'

import type { FieldChanges } from './diff'
import {
  captureDocumentChange,
  followRenames,
  markedLike,
  type ChildList,
  type DocumentChange,
  type DocumentSettings,
  type LayerUpdate,
  type SelectionChange,
  type StoredLayer
} from './document-change'
import { flatOutline, outlinePages, restoredPageOutline } from './page-outline'
import { writeRecord, type RecordChange, type Side } from './records'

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
/**
 * Items the edit changed, from `side`, over the live ones, when the edit kept the list's length
 * and items were at most added after it since, as a paint appended meanwhile is.
 */
function restoredItems(live: unknown[], before: unknown[], after: unknown[], side: Side) {
  const value = side === 'before' ? before : after
  if (before.length !== after.length || live.length < before.length) return value
  return live.map((item, index) =>
    index >= before.length || isEqual(before[index], after[index])
      ? item
      : structuredClone(value[index])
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
    const existing = had ? before.get(key) : after.get(key)
    const empty = emptyLike(existing)
    // A value that is not an object or map, or one missing now, takes the recorded one whole,
    // present or absent as recorded, even present holding nothing.
    if (!merged.has(key) || empty === undefined) {
      if (recorded.has(key)) merged.set(key, structuredClone(recorded.get(key)))
      else merged.delete(key)
      continue
    }
    // An entry one side lacks is an empty one there, so an entry the edit added keeps what
    // someone else put in it since, less what the edit put there.
    const states = {
      live: merged.get(key),
      before: had ? before.get(key) : empty,
      after: has ? after.get(key) : empty
    }
    const next = restoredField(states, side, depth - 1)
    if (!recorded.has(key) && isEmptyContainer(next)) merged.delete(key)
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
    // A child the edit did not place stays where it is, even moved elsewhere since.
    if (!moving.has(childId)) continue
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
    // Only the libraries the edit changed, by id; one someone else enabled since stays. The map
    // is written in place, as views may hold it.
    const byId = (bindings: EnabledLibraryBinding[] | undefined) =>
      new Map((bindings ?? []).map((binding) => [binding.libraryId, binding]))
    const before = byId(changes.before.libraries)
    const after = byId(changes.after.libraries)
    const recorded = side === 'before' ? before : after
    for (const id of new Set([...before.keys(), ...after.keys()])) {
      if (isEqual(before.get(id), after.get(id))) continue
      const binding = recorded.get(id)
      if (binding) graph.enabledLibraries.set(id, structuredClone(binding))
      else graph.enabledLibraries.delete(id)
    }
  }
}

function withChanges<T extends object>(value: T, changes: FieldChanges<T> | null, side: Side): T {
  if (!changes) return value
  const result = { ...value, ...structuredClone(changes[side]) }
  for (const key of changes.absent[side]) Reflect.deleteProperty(result, key)
  return result
}

/** Plugin data as entries by plugin and key, which is what tells two entries apart. */
function pluginDataEntries(value: unknown): Entries | null {
  if (!Array.isArray(value)) return null
  const entries: Entries = new Map()
  for (const entry of value as PluginDataEntry[]) {
    entries.set(`${entry.pluginId}\u0000${entry.key}`, entry)
  }
  return entries
}

/**
 * Plugin data back on `side`: only the entries the edit added, changed, or removed, by plugin
 * and key, so an entry someone else wrote on the layer since, such as another setting on the
 * document, stays.
 */
function restoredPluginData(states: FieldStates, side: Side): unknown {
  const live = pluginDataEntries(states.live)
  const before = pluginDataEntries(states.before)
  const after = pluginDataEntries(states.after)
  if (!live || !before || !after) return side === 'before' ? states.before : states.after
  return [...restoredEntries(live, before, after, side, 1).values()]
}

/**
 * Merges the page outline item by item once the canvases are back, so undoing one person's folder
 * edit keeps the folders and placements others changed since, and puts the canvases in its order.
 */
function restorePageOutline(
  graph: SceneGraph,
  change: DocumentChange,
  side: Side,
  staying: ReadonlySet<string>
): void {
  const field = OPEN_PENCIL_PLUGIN_DATA.pageFolders
  const root = graph.getNode(graph.rootId)
  if (!root) return
  const fields = change.updated.find((update) => update.id === root.id)?.fields
  const stored = {
    before: readPluginData(fields?.before.pluginData, field),
    after: readPluginData(fields?.after.pluginData, field)
  }
  const livePages = graph.getPages().map((page) => page.id)
  const internal = new Set(graph.getPages(true).map((page) => page.id))
  for (const id of livePages) internal.delete(id)
  const canvases = (of: Side) =>
    change.children[of]
      .find((list) => list.id === root.id)
      ?.childIds.filter((id) => !internal.has(id))
  if (isEqual(stored.before, stored.after) && !canvases(side)) return

  const live = readPluginData(root.pluginData, field) ?? []
  // Without folders on any side, the canvases' own order is the whole outline.
  if (live.length === 0 && !stored.before && !stored.after) return
  // A side without folders has its pages in the order of its canvases, which is the other side's
  // when the edit did not reorder them.
  const outlineOf = (of: Side, counterpart: Side) =>
    stored[of] ?? flatOutline(canvases(of) ?? outlinePages(stored[counterpart] ?? []))
  const listed = new Set(live.map((item) => item.id))
  const opposite = side === 'before' ? 'after' : 'before'
  const outline = restoredPageOutline({
    // Pages the outline does not list follow at the root.
    live: [...live, ...flatOutline(livePages.filter((id) => !listed.has(id)))],
    recorded: outlineOf(side, opposite),
    other: outlineOf(opposite, side),
    moved: change.movedPageItems,
    staying
  })
  const folders = outline.some((item) => item.name !== undefined) ? outline : undefined
  const pluginData = withPluginData(root.pluginData, field, folders)
  if (!isEqual(pluginData, root.pluginData)) {
    graph.restoreNodeProperties(root.id, { pluginData }, [])
  }
  orderCanvases(graph, outlinePages(outline))
}

function restoreLayer(graph: SceneGraph, update: LayerUpdate, side: Side): void {
  const node = graph.getNode(update.id)
  if (!node) return
  const changes: Partial<SceneNode> = {}
  if (update.fields) {
    const { before, after } = update.fields
    for (const key of Object.keys(update.fields[side]) as (keyof SceneNode)[]) {
      const states = { live: node[key], before: before[key], after: after[key] }
      const value =
        key === 'pluginData' ? restoredPluginData(states, side) : restoredField(states, side)
      Reflect.set(changes, key, value)
    }
  }
  if (update.source || update.fig) {
    changes.source = {
      ...withChanges(node.source, update.source, side),
      fig: withChanges(node.source.fig, update.fig, side)
    }
  }
  if (node.id === graph.rootId) {
    if (changes.pluginData) {
      // The page outline is merged once the canvases are back (`restorePageOutline`).
      const { pageFolders } = OPEN_PENCIL_PLUGIN_DATA
      changes.pluginData = withPluginData(
        withLiveComments(changes.pluginData, node.pluginData),
        pageFolders,
        readPluginData(node.pluginData, pageFolders)
      )
    }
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
    // The nearest ancestor that stays, found by the graph's walk, which stops on a parent cycle,
    // and the outermost removed layer below it, where the children go.
    const holder = live.parentId
      ? graph.closest(live.parentId, (node) => !removedIds.has(node.id))
      : undefined
    if (!holder) continue
    const outermost = graph.closest(id, (node) => node.parentId === holder.id) ?? live
    for (const childId of others) {
      graph.reparentNode(childId, holder.id)
      graph.insertChildAt(childId, holder.id, holder.childIds.indexOf(outermost.id))
    }
  }
}

/** Layers under `removed` ones that are not removed with them, outermost first. */
function unrecordedChildren(graph: SceneGraph, removed: readonly StoredLayer[]): string[] {
  const removedIds = new Set(removed.map((node) => node.id))
  return removed.flatMap(({ id }) =>
    (graph.getNode(id)?.childIds ?? []).filter((childId) => !removedIds.has(childId))
  )
}

/** The pages among `created` that hold layers someone else put there since, which stay. */
function pagesInUse(graph: SceneGraph, created: readonly StoredLayer[]): Set<string> {
  const pages = new Set(created.flatMap((node) => (node.type === 'CANVAS' ? [node.id] : [])))
  if (pages.size === 0) return pages
  const used = new Set(unrecordedChildren(graph, created).map((id) => graph.pageOf(id)))
  return new Set([...pages].filter((id) => used.has(id)))
}

/**
 * Deletes the pages a step deletes as they are now, as deleting them by hand does: with layers
 * loaded, drawn, or moved there since, and keeping main components used elsewhere. Returns the
 * recorded layers left to delete, those that were on no deleted page.
 */
function deletePagesAgain(graph: SceneGraph, deleted: readonly StoredLayer[]): StoredLayer[] {
  const pageIds = deleted.flatMap((node) => (node.type === 'CANVAS' ? [node.id] : []))
  if (pageIds.length === 0) return [...deleted]
  const inPages = new Set(pageIds)
  // Parents come first, so a layer's page is known before the layer.
  const elsewhere = deleted.filter(({ id, parentId }) => {
    if (parentId && inPages.has(parentId)) inPages.add(id)
    return !inPages.has(id)
  })
  keepUsedMainComponents(graph, pageIds)
  for (const id of pageIds) graph.deleteNode(id)
  return elsewhere
}

/**
 * Replays a recorded step. Redoing a page's deletion records the step again from what it deleted
 * this time, so its undo brings back the page as it was then rather than when first deleted, and
 * nothing when someone else had deleted the page: bringing it back is up to their undo.
 */
export function replayDocumentChange(graph: SceneGraph, change: DocumentChange, side: Side): void {
  const pages = side === 'after' ? change.deleted.filter((node) => node.type === 'CANVAS') : []
  if (pages.length === 0) {
    applyDocumentChange(graph, change, side)
    return
  }
  for (const page of pages) abandonFigPageLoad(graph, page.id)
  const finish = captureDocumentChange(graph, change.pageId)
  try {
    applyDocumentChange(graph, change, side)
  } catch (error) {
    // The step stays as it was recorded; only the recording ends.
    finish()
    throw error
  }
  const { renames: _renames, ...replayed } = finish()
  Object.assign(change, replayed)
}

/**
 * Puts what an edit touched back as it was on one side of it. The graph must be as the other
 * side left it; what the edit did not touch is left alone, and so are comments. A graph that
 * holds only part of the document, such as one page, gets the part of the change it has room
 * for.
 */
export function applyDocumentChange(graph: SceneGraph, change: DocumentChange, side: Side): void {
  // A page that stayed when its creation was undone, as others had drawn on it, is there already.
  const present = change.created.filter((node) => graph.getNode(node.id)?.type === 'CANVAS')
  const staying = new Set(side === 'after' ? present.map((node) => node.id) : [])
  const restored =
    side === 'before' ? change.deleted : change.created.filter((node) => !staying.has(node.id))
  // A layer the step brings back whose id another layer took meanwhile cannot come back without
  // replacing that one, so nothing changes.
  for (const { id } of restored) {
    if (graph.getNode(id)) throw new Error(`Layer id collision ${id}: the step cannot be replayed`)
  }
  if (change.settings) restoreSettings(graph, change.settings, side)
  restoreRecordChanges(graph.variableCollections, change.collections, side, (id) =>
    graph.willChangeCollection(id)
  )
  restoreRecordChanges(graph.variables, change.variables, side, (id) =>
    graph.willChangeVariable(id)
  )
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
    for (const list of change.children[side]) {
      const placed = list.placed?.filter((id) => !staying.has(id))
      restoreChildList(graph, placed ? { ...list, placed } : list, broughtBack)
    }
    if (side === 'before') for (const id of pagesInUse(graph, change.created)) staying.add(id)
    const removed =
      side === 'before'
        ? change.created.filter((node) => !staying.has(node.id))
        : deletePagesAgain(graph, change.deleted)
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
    restorePageOutline(graph, change, side, staying)
  })
  // What variant switches kept for layers the edit renamed, and the copies removed inside them,
  // follow them to this side's ids.
  followRenames(graph, change.renames, side)
  graph.clearAbsPosCache()
}

/**
 * The variables whose values the step changes, as an edit of a value or a conversion of colors
 * does; adding, copying, or reordering variables changes none, so layers keep what they saved.
 */
/**
 * The variables whose values the step changes, as an edit of a value or a conversion of colors
 * does, and those of a collection whose default mode or modes it changes, which they resolve in.
 * Adding, copying, or reordering variables changes none, so layers keep what they saved.
 */
function changedVariableIds(graph: SceneGraph, change: DocumentChange): string[] {
  const valued = change.variables.flatMap(({ id, before, after }) =>
    before && after && !isEqual(before.valuesByMode, after.valuesByMode) ? [id] : []
  )
  const remoded = new Set(
    change.collections.flatMap(({ id, before, after }) =>
      before &&
      after &&
      (before.defaultModeId !== after.defaultModeId || !isEqual(before.modes, after.modes))
        ? [id]
        : []
    )
  )
  const inRemoded = [...graph.variables.values()]
    .filter((variable) => remoded.has(variable.collectionId))
    .map(({ id }) => id)
  return uniq([...valued, ...inRemoded])
}

/** Layers whose bindings the step changed, which take their variables' values as they are now. */
function rebound(change: DocumentChange): string[] {
  return change.updated.flatMap(({ id, fields }) =>
    fields && Object.hasOwn(fields.after, 'boundVariables') ? [id] : []
  )
}

/**
 * Restores records in place where they exist, as views may hold them. A record on both sides
 * takes back only what the step changed in it, such as one mode's value, so what someone else
 * changed in it since, such as another mode's, stays.
 */
function restoreRecordChanges<T extends object>(
  target: Map<string, T>,
  changes: readonly RecordChange<T>[],
  side: Side,
  willChange: (id: string) => void
): void {
  for (const change of changes) {
    // An edit recording meanwhile, such as an agent's waiting on a download, sees undo's change.
    willChange(change.id)
    const live = target.get(change.id)
    const { before, after } = change
    if (live && before && after) {
      const merged = restoredField({ live, before, after }, side)
      if (isPlainObject(merged)) Object.assign(live, merged)
      for (const key of Object.keys(live)) {
        if (isPlainObject(merged) && !Object.hasOwn(merged, key)) Reflect.deleteProperty(live, key)
      }
    } else {
      writeRecord(target, change.id, change[side])
    }
  }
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
  replayDocumentChange(ctx.graph, change, side)
  // Someone else may have deleted the other pages since: a document always has one to show.
  if (ctx.graph.getPages().length === 0) {
    setDefaultPageBackground(ctx.graph, ctx.graph.addPage('Page 1'), ctx.state.theme)
  }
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
  const variables = changedVariableIds(ctx.graph, change)
  if (variables.length > 0) reconcileVariableLayouts(ctx.graph, { variables })
  // A binding brought back resolves against its variable as it is now, not as it was.
  const subtrees = rebound(change)
  if (subtrees.length > 0) reconcileVariableLayouts(ctx.graph, { subtrees })
  if (pageIds.has(ctx.state.currentPageId)) {
    const selected = selectedAfterReplay(ctx, selection, side)
    ctx.setSelectedIds(new Set([...selected].filter((id) => ctx.graph.getNode(id))))
    ctx.state.hoveredNodeId = null
  }
  ctx.requestRender()
}
