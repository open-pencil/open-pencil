import { isEqual, omit, pickBy } from 'es-toolkit'

import type {
  ColorProfile,
  EnabledLibraryBinding,
  FigmaSourcePayload,
  SceneGraph,
  SceneNode,
  SourceMetadata,
  Variable,
  VariableCollection
} from '@open-pencil/scene-graph'
import type { TouchedCheckpoint } from '@open-pencil/scene-graph/checkpoint'
import { withLiveComments } from '@open-pencil/scene-graph/comments'
import { renameKeptOverrides, renameRemovedCopies } from '@open-pencil/scene-graph/instances'
import { cloneInstanceOverrideState } from '@open-pencil/scene-graph/instances/overrides'
import { interactionTargetIds } from '@open-pencil/scene-graph/interactions'
import {
  createSceneMutationImpact,
  recordSceneMutations
} from '@open-pencil/scene-graph/mutation-impact'
import { createDefaultNode } from '@open-pencil/scene-graph/node-defaults'

import { diffFields, type FieldChanges } from './diff'
import {
  adoptChanges,
  adoptRecordChanges,
  copyRecord,
  recordChangesOf,
  type RecordChange,
  type RecordCopies,
  type Side
} from './records'
import { renamesTo } from './renamed-layers'

/**
 * The fields an edit changed on a layer that exists on both sides. Source metadata is compared
 * a level down and its `.fig` payload a level below that, so marking a field edited keeps that
 * change rather than the layer's whole `.fig` record.
 */
export interface LayerUpdate {
  id: string
  fields: FieldChanges<SceneNode> | null
  source: FieldChanges<SourceMetadata> | null
  fig: FieldChanges<FigmaSourcePayload> | null
}

/**
 * A layer an edit created or deleted, as its step keeps it: the fields that differ from a new
 * layer of its type, which `SceneGraph.createNode` fills back in. A layer has some 170 fields and
 * most hold their defaults, so a step costs what its layers hold rather than every field of each.
 */
export type StoredLayer = Partial<SceneNode> &
  Pick<SceneNode, 'id' | 'type' | 'parentId' | 'childIds'>

/**
 * Settings of the whole document that the graph holds rather than a layer: its color profile and
 * the libraries it uses.
 */
export interface DocumentSettings {
  colorSpace: ColorProfile
  libraries: EnabledLibraryBinding[]
}

/**
 * What undo and redo select: nothing on the page the edit changed, the selection as it stands
 * less layers that no longer exist, or what was selected on each side of the edit.
 */
export type SelectionChange =
  | 'clear'
  | 'keep'
  | { before: string[]; after: string[]; canvasRootId?: string }

/** A parent's children in one state, listed parents first. */
export interface ChildList {
  id: string
  childIds: string[]
  /**
   * The children the edit itself put in the list, created, moved in, or reordered. Restoring the
   * list moves only these and the layers it brings back, each after the nearest child before it
   * in the list, so an order someone else gave the rest meanwhile stays. Without it, the whole
   * list is restored.
   */
  placed?: string[]
}

/**
 * What one edit did to the document: copies of only the layers, variables, and collections it
 * created, deleted, or changed, on any page, so an undo step costs what the edit touched rather
 * than a copy of the document. Comments on the document node are left out, as undo never takes
 * them back.
 */
export interface DocumentChange {
  /** The page the edit ran on, which a review of it shows. */
  pageId: string
  /** Pages whose layers the edit changed, laid out again when it is undone or redone. */
  pageIds: string[]
  /** Layers as the edit left them, parents first. */
  created: StoredLayer[]
  /** Layers as they were before the edit removed them, parents first. */
  deleted: StoredLayer[]
  /** Fields the edit changed on layers that exist in both states, children aside. */
  updated: LayerUpdate[]
  /** Child lists that differ between the states, each side's parents first. */
  children: Record<Side, ChildList[]>
  variables: RecordChange<Variable>[]
  collections: RecordChange<VariableCollection>[]
  /** Document settings the edit changed, or null. */
  settings: FieldChanges<DocumentSettings> | null
  /**
   * The order of the document's collections on each side, which panels list them in, when the
   * edit changed it; null otherwise.
   */
  collectionOrder: Record<Side, string[]> | null
  /**
   * Layers the edit gave new ids, one list of old and new ids per `renameNodes` call, in order.
   * Undo and redo move what is kept for them along (`followRenames`).
   */
  renames: RenameBatch[]
}

/** One `SceneGraph.renameNodes` call: each renamed layer's old and new id. */
export type RenameBatch = Array<[from: string, to: string]>

/** Moves what switches kept for renamed layers, and the copies removed in them, to `side`'s ids. */
export function followRenames(
  graph: SceneGraph,
  renames: readonly RenameBatch[],
  side: Side
): void {
  for (const renamed of renamesTo(renames, side)) {
    renameKeptOverrides(graph, renamed)
    renameRemovedCopies(graph, renamed)
  }
}

function documentSettings(graph: SceneGraph): DocumentSettings {
  return {
    colorSpace: graph.documentColorSpace,
    libraries: structuredClone([...graph.enabledLibraries.values()])
  }
}

/** Layers by id: the live graph's, or those captured before the edit. */
type Lookup = Pick<ReadonlyMap<string, SceneNode>, 'get' | 'size'>

const NESTED_FIELDS: ReadonlySet<keyof SceneNode> = new Set(['childIds', 'parentId', 'source'])
const SOURCE_PAYLOAD: ReadonlySet<keyof SourceMetadata> = new Set(['fig'])

function diffLayer(id: string, previous: SceneNode, current: SceneNode): LayerUpdate | null {
  const update: LayerUpdate = {
    id,
    fields: diffFields(id, previous, current, NESTED_FIELDS),
    source: diffFields(id, previous.source, current.source, SOURCE_PAYLOAD),
    fig: diffFields(id, previous.source.fig, current.source.fig)
  }
  return update.fields || update.source || update.fig ? update : null
}

/**
 * `editedFields` marking plugin data edited as `live` does. The mark makes `.fig` export write
 * the document node's comments, so it follows them rather than undo.
 */
export function markedLike(editedFields: string[], live: SceneNode): string[] {
  const marked = live.source.editedFields.includes('pluginData')
  if (editedFields.includes('pluginData') === marked) return editedFields
  return marked
    ? [...editedFields, 'pluginData']
    : editedFields.filter((field) => field !== 'pluginData')
}

/** The document node holding the comments of `live`, as undo never takes them back. */
function withCommentsOf(root: SceneNode, live: SceneNode): SceneNode {
  return {
    ...root,
    pluginData: withLiveComments(root.pluginData, live.pluginData),
    source: { ...root.source, editedFields: markedLike(root.source.editedFields, live) }
  }
}

/** Whether `layer` or a link it holds (parent, component, child, connector end, interaction) names an id. */
function namesAny(layer: SceneNode, ids: ReadonlySet<string>): boolean {
  const named = (id: string | null | undefined) => id != null && ids.has(id)
  return (
    named(layer.id) ||
    named(layer.parentId) ||
    named(layer.componentId) ||
    layer.childIds.some(named) ||
    named(layer.connectorStart?.nodeId) ||
    named(layer.connectorEnd?.nodeId) ||
    interactionTargetIds(layer.interactions).some(named)
  )
}

/**
 * A copy that keeps the layer's values as they are now. Values are replaced, never written into
 * (`materialize-instance.ts` in `@open-pencil/fig`), so sharing them is safe; the graph edits
 * child lists, source metadata, and override maps in place, so those are copied.
 */
function captureNode(node: SceneNode): SceneNode {
  const { source, instanceOverrides } = node
  return {
    ...node,
    childIds: [...node.childIds],
    source: { ...source, fig: { ...source.fig, rawNodeFields: { ...source.fig.rawNodeFields } } },
    instanceOverrides: cloneInstanceOverrideState(instanceOverrides)
  }
}

/** A copy of `node` that leaves out the fields a new layer of its type starts with. */
function storeLayer(node: SceneNode): StoredLayer {
  const defaults = createDefaultNode(() => node.id, node.type)
  const fields = pickBy(node, (value, key) => !isEqual(value, defaults[key]))
  const { id, type, parentId, childIds } = node
  return structuredClone({ ...fields, id, type, parentId, childIds })
}

/**
 * A layer and its ancestors, nearest first. Like `SceneGraph.closest`, the walk visits at most as
 * many layers as there are, so a parent cycle in bad data cannot hang it.
 */
function* lineage(nodes: Lookup, id: string): Generator<SceneNode> {
  let node = nodes.get(id)
  for (let steps = 0; node && steps < nodes.size; steps++) {
    yield node
    node = node.parentId ? nodes.get(node.parentId) : undefined
  }
}

function pageOf(nodes: Lookup, id: string): string | null {
  for (const node of lineage(nodes, id)) if (node.type === 'CANVAS') return node.id
  return null
}

function depthIn(nodes: Lookup, id: string): number {
  let depth = 0
  for (const node of lineage(nodes, id)) if (node.parentId) depth++
  return depth
}

/** Adds one touched layer to the change, given its state on each side, if it has one. */
function recordLayer(
  change: DocumentChange,
  id: string,
  previous: SceneNode | undefined,
  current: SceneNode | undefined,
  placed: ReadonlySet<string> | undefined
): void {
  const list = (childIds: readonly string[]): ChildList => ({
    id,
    childIds: [...childIds],
    ...(placed ? { placed: childIds.filter((child) => placed.has(child)) } : {})
  })
  if (previous && !isEqual(previous.childIds, current?.childIds ?? [])) {
    change.children.before.push(list(previous.childIds))
  }
  if (current && !isEqual(current.childIds, previous?.childIds ?? [])) {
    change.children.after.push(list(current.childIds))
  }
  if (!previous) {
    if (current) change.created.push(storeLayer(current))
  } else if (!current) {
    change.deleted.push(storeLayer(previous))
  } else {
    const update = diffLayer(id, previous, current)
    if (update) change.updated.push(update)
  }
}

/** The layers a recorded mutation touched, including the parents it moved layers between. */
function touchedIds(impact: ReturnType<typeof createSceneMutationImpact>): Set<string> {
  return new Set([
    ...impact.changedNodeIds,
    ...impact.previousParentIds,
    ...impact.currentParentIds
  ])
}

/**
 * Starts recording an edit made from `pageId`. Call the returned function once the edit is
 * done, also when it failed, to stop recording and get what the edit changed.
 *
 * Nothing is copied up front, so recording costs what the edit touches: a layer is copied the
 * first time the graph reports it about to change (`SceneGraph.observeNodeChanges`), with its
 * ancestors below the page, which keep instance override maps the graph writes into in place,
 * and a variable or collection the first time it is reported (`willChangeVariable`).
 *
 * While the edit waits outside itself (`SceneGraph.waitOutsideEdit`), changes are someone else's:
 * they stay out of the edit, and a layer or record they changed that the edit had not starts
 * from its new state. When layers the edit copied or added are renamed meanwhile, or others take
 * their ids, the edit's ids no longer name them, which `lostTrack` is told.
 */
export function captureDocumentChange(
  graph: SceneGraph,
  pageId: string,
  lostTrack?: () => void
): () => DocumentChange {
  const captured = new Map<string, SceneNode>()
  const created = new Set<string>()
  const variables: RecordCopies<Variable> = new Map()
  const collections: RecordCopies<VariableCollection> = new Map()
  const impact = createSceneMutationImpact()
  let elsewhere: ReturnType<typeof createSceneMutationImpact> | null = null
  const layersAtPause = new Map<string, SceneNode>()
  const variablesAtPause: RecordCopies<Variable> = new Map()
  const collectionsAtPause: RecordCopies<VariableCollection> = new Map()
  const renames: RenameBatch[] = []
  const unbindEvents = recordSceneMutations(graph, impact, () => !elsewhere)
  // Document settings and collection order before the edit, rebased like layers and records
  // when someone else changes them while the edit waits outside itself.
  let settingsBefore = documentSettings(graph)
  let collectionsBefore = [...graph.variableCollections.keys()]
  let settingsAtPause = settingsBefore
  let orderAtPause = collectionsBefore
  // The layers the edit itself puts somewhere, as someone else's reorder meanwhile is not.
  const placed = new Set<string>()
  const place = (id: string) => {
    if (!elsewhere) placed.add(id)
  }
  const unbindPlacement = graph.onNodeEvents({
    created: (node) => place(node.id),
    reparented: (id) => place(id),
    reordered: (id) => place(id)
  })
  let stopElsewhere: () => void = () => undefined
  /**
   * Whether a rename moves ids the edit names: those of layers it added, and any its copies of
   * layers as they were hold, or one of either that another layer takes.
   */
  const followsRename = (renamed: ReadonlyMap<string, string>) => {
    const sources = new Set(renamed.keys())
    return (
      [...renamed].some(([from, to]) => created.has(from) || created.has(to) || captured.has(to)) ||
      [...captured.values()].some((layer) => namesAny(layer, sources))
    )
  }

  /** Copies `node` and each ancestor below its page not copied yet, nearest first. */
  function copyLineage(node: SceneNode) {
    for (const layer of lineage(graph.nodes, node.id)) {
      if (captured.has(layer.id) || created.has(layer.id)) return
      if (layer !== node && layer.type === 'CANVAS') return
      captured.set(layer.id, captureNode(layer))
    }
  }

  const unobserve = graph.observeNodeChanges({
    created: (node) => {
      if (!elsewhere) created.add(node.id)
    },
    before: (node) => {
      if (!elsewhere) copyLineage(node)
      else if (!layersAtPause.has(node.id)) layersAtPause.set(node.id, captureNode(node))
    },
    renamed: (renamed) => {
      if (!elsewhere) renames.push([...renamed])
      // Someone else's rename of layers the edit never named leaves its ids where they were.
      else if (followsRename(renamed)) lostTrack?.()
    },
    beforeRecord: (kind, id) => {
      if (kind === 'variable') {
        copyRecord(elsewhere ? variablesAtPause : variables, graph.variables, id)
      } else {
        copyRecord(elsewhere ? collectionsAtPause : collections, graph.variableCollections, id)
      }
    },
    pause: () => {
      if (elsewhere) return
      settingsAtPause = documentSettings(graph)
      orderAtPause = [...graph.variableCollections.keys()]
      const other = createSceneMutationImpact()
      elsewhere = other
      stopElsewhere = recordSceneMutations(graph, other)
    },
    resume: () => {
      if (!elsewhere) return
      stopElsewhere()
      const own = touchedIds(impact)
      for (const id of new Set([...touchedIds(elsewhere), ...layersAtPause.keys()])) {
        const baseline = captured.get(id)
        if (!baseline) continue
        const node = graph.getNode(id)
        const atPause = layersAtPause.get(id)
        // A layer removed meanwhile is no longer the edit's to put back.
        if (!node) captured.delete(id)
        else if (!own.has(id)) captured.set(id, captureNode(node))
        else if (atPause) captured.set(id, adoptChanges(baseline, atPause, node))
      }
      layersAtPause.clear()
      adoptRecordChanges(variables, variablesAtPause, graph.variables)
      adoptRecordChanges(collections, collectionsAtPause, graph.variableCollections)
      variablesAtPause.clear()
      collectionsAtPause.clear()
      settingsBefore = adoptChanges(settingsBefore, settingsAtPause, documentSettings(graph))
      // An order the edit had not changed by the pause starts from the one someone else gave it.
      if (isEqual(collectionsBefore, orderAtPause)) {
        collectionsBefore = [...graph.variableCollections.keys()]
      }
      elsewhere = null
    }
  })

  return () => {
    unobserve()
    unbindEvents()
    unbindPlacement()
    stopElsewhere()

    // Layers not copied are as they were, apart from those the edit added.
    const previous: Lookup = {
      get: (id) => captured.get(id) ?? (created.has(id) ? undefined : graph.getNode(id)),
      size: graph.nodes.size + captured.size
    }
    // Ancestors are copied because the graph writes instance overrides into them in place. Layers
    // the edit created count even when an observer failing on the event left them unreported.
    const ids = new Set([...touchedIds(impact), ...captured.keys(), ...created])
    const change = buildDocumentChange(
      graph,
      pageId,
      ids,
      previous,
      created,
      {
        variables: recordChangesOf(variables, graph.variables),
        collections: recordChangesOf(collections, graph.variableCollections)
      },
      placed
    )
    change.settings = diffFields('document', settingsBefore, documentSettings(graph))
    const collectionsAfter = [...graph.variableCollections.keys()]
    if (!isEqual(collectionsBefore, collectionsAfter)) {
      change.collectionOrder = { before: collectionsBefore, after: collectionsAfter }
    }
    change.renames = renames
    return change
  }
}

type RecordChanges = Pick<DocumentChange, 'variables' | 'collections'>

/**
 * The change of the touched layers `ids`, given each one's state before the edit in `previous`,
 * which also gives the ancestors of layers the edit moved or removed. A layer neither in
 * `previous` nor `created` changed without telling observers and has no state to go back to.
 */
function buildDocumentChange(
  graph: SceneGraph,
  pageId: string,
  ids: Iterable<string>,
  previous: Lookup,
  created: ReadonlySet<string>,
  records: RecordChanges,
  placed?: ReadonlySet<string>
): DocumentChange {
  const change: DocumentChange = {
    ...emptyDocumentChange(pageId),
    variables: records.variables,
    collections: records.collections
  }
  const pageIds = new Set<string>()
  for (const id of ids) {
    const before = previous.get(id)
    if (!before && !created.has(id)) continue
    const current = graph.getNode(id)
    // Comments are never part of an undo step.
    const kept = before && current && id === graph.rootId ? withCommentsOf(before, current) : before
    recordLayer(change, id, kept, current, placed)
    for (const page of [pageOf(previous, id), pageOf(graph.nodes, id)]) if (page) pageIds.add(page)
  }
  change.pageIds = [...pageIds]
  const byDepth = (nodes: Lookup) => (a: { id: string }, b: { id: string }) =>
    depthIn(nodes, a.id) - depthIn(nodes, b.id)
  change.created.sort(byDepth(graph.nodes))
  change.children.after.sort(byDepth(graph.nodes))
  change.deleted.sort(byDepth(previous))
  change.children.before.sort(byDepth(previous))
  return change
}

/** A change that changed nothing, as an edit that failed or did nothing records. */
export function emptyDocumentChange(pageId: string): DocumentChange {
  return {
    pageId,
    pageIds: [],
    created: [],
    deleted: [],
    updated: [],
    children: { before: [], after: [] },
    variables: [],
    collections: [],
    settings: null,
    collectionOrder: null,
    renames: []
  }
}

/** The variables and collections an edit changed, against the copies a checkpoint took. */
export function recordChanges(graph: SceneGraph, checkpoint: TouchedCheckpoint): RecordChanges {
  return {
    variables: recordChangesOf(checkpoint.variables, graph.variables),
    collections: recordChangesOf(checkpoint.variableCollections, graph.variableCollections)
  }
}

/**
 * What a property edit observed by `checkpoint` changed, at the cost of the layers it touched:
 * each copied layer is compared with the live one. Layers the checkpoint did not copy are read
 * live, which they still are, so the pages of the copied layers are found.
 */
export function documentChangeFromCheckpoint(
  graph: SceneGraph,
  pageId: string,
  checkpoint: TouchedCheckpoint,
  records: RecordChanges = recordChanges(graph, checkpoint)
): DocumentChange {
  const created = new Set([...checkpoint.reported].filter((id) => !checkpoint.nodes.has(id)))
  // A layer the edit created has no state before it, though the live graph now holds one.
  const previous: Lookup = {
    get: (id) => checkpoint.nodes.get(id) ?? (created.has(id) ? undefined : graph.getNode(id)),
    size: graph.nodes.size
  }
  const ids = [...checkpoint.nodes.keys(), ...created]
  return buildDocumentChange(graph, pageId, ids, previous, created, records)
}

/**
 * How many layers `checkpoint` saw reported whose own fields now differ, children, parent, and
 * source metadata aside: the layers whose content an undo step would hold. A write of the value a
 * layer already had is not counted.
 */
export function countChangedLayers(graph: SceneGraph, checkpoint: TouchedCheckpoint): number {
  const skipped = [...NESTED_FIELDS]
  let count = 0
  for (const id of checkpoint.reported) {
    const previous = checkpoint.nodes.get(id)
    const current = graph.getNode(id)
    const same = previous && current && isEqual(omit(previous, skipped), omit(current, skipped))
    if (!same) count++
  }
  return count
}

export function isEmptyDocumentChange(change: DocumentChange): boolean {
  return (
    change.created.length === 0 &&
    change.deleted.length === 0 &&
    change.updated.length === 0 &&
    change.children.before.length === 0 &&
    change.children.after.length === 0 &&
    change.variables.length === 0 &&
    change.collections.length === 0 &&
    change.settings === null &&
    change.collectionOrder === null &&
    change.renames.length === 0
  )
}

/**
 * The change of an edit already made, from the state before it of each layer it touched, as a
 * drag that writes as it goes records once it lands: `previous` holds those layers as they were,
 * including the parents of a layer it moved between them, with their child lists then.
 */
export function documentChangeFromStates(
  graph: SceneGraph,
  pageId: string,
  previous: ReadonlyMap<string, SceneNode>,
  createdIds: Iterable<string> = [],
  placed?: ReadonlySet<string>
): DocumentChange {
  const created = new Set(createdIds)
  const lookup: Lookup = {
    get: (id) => previous.get(id) ?? (created.has(id) ? undefined : graph.getNode(id)),
    size: graph.nodes.size
  }
  const ids = new Set([...previous.keys(), ...created])
  const records = { variables: [], collections: [] }
  return buildDocumentChange(graph, pageId, ids, lookup, created, records, placed)
}

/** One layer's fields before an edit already made, which `documentChangeFromFields` records. */
export interface FieldEdit {
  id: string
  before: Partial<SceneNode>
}

/**
 * The change of an edit already made that rewrote fields of layers, given what each field held
 * before it. Layers that no longer exist are left out.
 */
export function documentChangeFromFields(
  graph: SceneGraph,
  pageId: string,
  edits: Iterable<FieldEdit>
): DocumentChange {
  const previous = new Map<string, SceneNode>()
  for (const { id, before } of edits) {
    const node = previous.get(id) ?? graph.getNode(id)
    if (node) previous.set(id, { ...node, ...before })
  }
  return documentChangeFromStates(graph, pageId, previous)
}
