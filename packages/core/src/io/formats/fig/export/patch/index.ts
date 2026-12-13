import { isEqual } from 'es-toolkit/predicate'

import {
  figCheckpointRecords,
  type FigArchiveRecordInfo,
  type FigRecordPatch,
  type FigUnreadVariable
} from '@open-pencil/fig'
import {
  FigBlobTable,
  nameImagesForFigma,
  type FigNodeChangeExportRuntime,
  sceneNodeToKiwi
} from '@open-pencil/fig/node-change'
import { guidToString, stringToGuid } from '@open-pencil/kiwi/fig/guid'
import type { SceneGraph, SceneNode } from '@open-pencil/scene-graph'
import { computeImageHash } from '@open-pencil/scene-graph/images'
import { repairDoubledCopies } from '@open-pencil/scene-graph/instances'
import { hasMotion } from '@open-pencil/scene-graph/motion'
import { siblingOrderKeys } from '@open-pencil/scene-graph/order-keys'
import type { GUID } from '@open-pencil/scene-graph/primitives'
import { ownsSlotContent } from '@open-pencil/scene-graph/slots'
import {
  collectionsBoundIn,
  getNodeVariableModeId,
  layersResolvingCollections,
  layersUsingVariables
} from '@open-pencil/scene-graph/variables'
import { appendAll } from '@open-pencil/std/arrays'

import { figCompressionLevel } from '#core/io/formats/fig/compression'
import {
  figExportRecordOptions,
  type FigExportSetup,
  figFileExtras,
  type FigFileExtrasOptions,
  type KiwiNodeChange,
  prepareFigExport
} from '#core/io/formats/fig/export/setup'
import {
  appendVariableNodeChanges,
  sequentialPositions
} from '#core/io/formats/fig/export/variables'
import { figArchive, type FigArchiveAccess } from '#core/kiwi/fig/session/archive/access'
import {
  archiveBaseline,
  archiveChanges,
  type ArchiveChangeSummary
} from '#core/kiwi/fig/session/archive/changes'
import {
  isReaderPagePending,
  populateFigPage,
  readerCheckpoint
} from '#core/kiwi/fig/session/document-state'

import { keepCitedBlobs } from './blobs'
import { narrowToChangedFields, type RecordWriter } from './fields'
import { addKeptComponents, keptUsedOnUnloadedPages } from './kept'
import { recordOwner } from './owner'
import { addAnimatedSlides, addTransitionSlides } from './slides'

/** The component definition a record sits in, if any. */
function enclosingComponent(graph: SceneGraph, id: string): SceneNode | undefined {
  for (let node = graph.getNode(id); node;) {
    if (node.type === 'COMPONENT') return node
    if (node.type === 'CANVAS') return undefined
    node = node.parentId ? graph.getNode(node.parentId) : undefined
  }
  return undefined
}

interface RecordPlan {
  /** Layers whose records are written: pages, and layers outside instances. */
  records: Set<string>
  orderKeys: Map<string, string>
  removed: GUID[]
  replaceVariables: boolean
}

/** The layer each archive record became, by record GUID, and the record each such layer is. */
interface ArchiveRecords {
  byGuid: ReadonlyMap<string, string>
  byNode: ReadonlyMap<string, string>
  /** Records a component loop repair left out, which have no layer to keep them. */
  dropped: readonly string[]
  /** Kept main components that instances on pages not loaded yet still use. */
  keptUsedUnloaded?: ReadonlySet<string>
}

function archiveRecords(graph: SceneGraph): ArchiveRecords | null {
  const checkpoint = readerCheckpoint(graph)
  if (!checkpoint) return null
  const byGuid = figCheckpointRecords(checkpoint)
  return {
    byGuid,
    byNode: new Map([...byGuid].map(([guid, nodeId]) => [nodeId, guid])),
    dropped: checkpoint.droppedRecordIds ?? []
  }
}

/**
 * A set's variants write their copies of its boolean, text, swap, and slot properties from the
 * set's, so an edited set writes its variants too; only the fields that differ are patched. A
 * variant defining a property itself, as an older OpenPencil saved one, writes it as its set's,
 * which the set's saved record lacks, so an edited one writes its set and siblings as well.
 */
function addSetVariants(
  graph: SceneGraph,
  changes: ArchiveChangeSummary,
  add: (id: string) => unknown
): void {
  const sets = new Set<string>()
  for (const id of changes.touched) {
    const node = graph.getNode(id)
    if (node?.type === 'COMPONENT_SET') sets.add(id)
    const parent = node?.parentId ? graph.getNode(node.parentId) : undefined
    if (
      node?.type === 'COMPONENT' &&
      parent?.type === 'COMPONENT_SET' &&
      node.componentPropertyDefinitions.some((definition) => definition.type !== 'VARIANT')
    )
      sets.add(parent.id)
  }
  for (const id of sets) {
    add(id)
    for (const child of graph.getChildren(id)) if (child.type === 'COMPONENT') add(child.id)
  }
}

/** An edited component changes every instance of it, and so every component nesting one. */
function addComponentInstances(
  graph: SceneGraph,
  records: Set<string>,
  add: (id: string) => string | null
): void {
  const visited = new Set<string>()
  const pending = Array.from(records)
  for (let id = pending.pop(); id !== undefined; id = pending.pop()) {
    const component = enclosingComponent(graph, id)
    if (!component || visited.has(component.id)) continue
    visited.add(component.id)
    for (const instanceId of graph.instanceIndex.get(component.id) ?? []) {
      const owner = add(instanceId)
      if (owner) pending.push(owner)
    }
  }
}

/**
 * Records carry the values of the variables they use, through aliases and on their characters
 * too, and the modes they set. Figma draws those saved values until it resolves the binding again.
 */
function addVariableUsers(
  graph: SceneGraph,
  changes: ArchiveChangeSummary,
  add: (id: string) => unknown
): void {
  for (const node of layersUsingVariables(graph, changes.changedVariables)) add(node.id)
  if (!changes.collectionsChanged) return
  for (const node of graph.nodes.values())
    if (Object.keys(node.variableModes).length > 0) add(node.id)
  // A new default mode changes what layers with no mode of their own resolve.
  const saved = new Map(archiveBaseline(graph)?.collections)
  const defaultsChanged = new Set(
    [...graph.variableCollections.values()]
      .filter((collection) => {
        const before = saved.get(collection.id)
        return before !== undefined && before.defaultModeId !== collection.defaultModeId
      })
      .map((collection) => collection.id)
  )
  if (defaultsChanged.size === 0) return
  const pages = graph.getPages(true).map((page) => page.id)
  for (const layer of layersResolvingCollections(graph, pages, defaultsChanged)) add(layer.id)
}

/**
 * A layer whose mode for a collection changed, set on it or met where it moved to, changes the
 * values its layers resolve from that collection, and their records carry those values.
 */
function addModeChangeUsers(graph: SceneGraph, add: (id: string) => unknown): void {
  const baseline = archiveBaseline(graph)
  if (!baseline) return
  for (const [id, before] of baseline.before) {
    const node = graph.getNode(id)
    if (!node) continue
    if (before.parentId === node.parentId && isEqual(before.variableModes, node.variableModes))
      continue
    const changed = new Set(
      [...collectionsBoundIn(graph, [id])].filter(
        (collectionId) =>
          savedModeId(graph, baseline.before, before, collectionId) !==
          getNodeVariableModeId(graph, id, collectionId)
      )
    )
    if (changed.size === 0) continue
    for (const layer of layersResolvingCollections(graph, [id], changed)) add(layer.id)
  }
}

/** The mode a layer had when the archive was saved, read up the ancestors it had then. */
function savedModeId(
  graph: SceneGraph,
  saved: ReadonlyMap<string, SceneNode>,
  layer: SceneNode,
  collectionId: string
): string | undefined {
  for (let node: SceneNode | undefined = layer; node;) {
    const modeId = node.variableModes[collectionId]
    if (modeId) return modeId
    node = node.parentId ? (saved.get(node.parentId) ?? graph.getNode(node.parentId)) : undefined
  }
  return graph.variableCollections.get(collectionId)?.defaultModeId
}

/** Siblings keep the positions the archive saved; one that cannot moves, and so is written. */
function siblingPositions(graph: SceneGraph, records: Set<string>): Map<string, string> {
  const orderKeys = new Map<string, string>()
  const parents = new Set<string>()
  for (const id of records) {
    const node = graph.getNode(id)
    if (node && node.type !== 'CANVAS' && node.sharedStyleType === null && node.parentId)
      parents.add(node.parentId)
  }
  for (const parentId of parents) {
    // Styles are records of the internal canvas, wherever the document keeps them.
    const siblings = graph.getChildren(parentId).filter((child) => child.sharedStyleType === null)
    const keys = siblingOrderKeys(siblings.map((sibling) => sibling.source.orderKey))
    siblings.forEach((sibling, index) => {
      orderKeys.set(sibling.id, keys[index])
      if (keys[index] !== sibling.source.orderKey) records.add(sibling.id)
    })
  }
  return orderKeys
}

/**
 * Styles' positions on the internal canvas: the ones the archive saved, and new ones after the
 * internal canvas's records.
 */
function stylePositions(graph: SceneGraph, records: Set<string>, orderKeys: Map<string, string>) {
  const styles = [...records].flatMap((id) => {
    const node = graph.getNode(id)
    return node?.sharedStyleType ? [node] : []
  })
  for (const style of styles)
    if (style.source.orderKey) orderKeys.set(style.id, style.source.orderKey)
  const placed = styles.filter((style) => !style.source.orderKey)
  if (placed.length === 0) return
  const internal = graph.getPages(true).find((page) => page.internalOnly)
  const saved = (internal ? graph.getChildren(internal.id) : [])
    .filter((child) => !placed.includes(child))
    .map((child) => child.source.orderKey)
  const keys = siblingOrderKeys([...saved, ...placed.map(() => undefined)])
  placed.forEach((style, index) => orderKeys.set(style.id, keys[saved.length + index]))
}

function planRecords(
  graph: SceneGraph,
  changes: ArchiveChangeSummary,
  archived: ArchiveRecords
): RecordPlan {
  const records = new Set<string>()
  const add = (id: string) => {
    const owner = recordOwner(graph, id)
    if (owner) records.add(owner)
    return owner
  }
  for (const id of changes.touched) add(id)
  addSetVariants(graph, changes, add)
  addModeChangeUsers(graph, add)
  addComponentInstances(graph, records, add)
  addTransitionSlides(graph, changes, add)
  addAnimatedSlides(graph, changes, add)
  const unused = addKeptComponents(
    graph,
    (id) => archived.byNode.has(id),
    add,
    archived.keptUsedUnloaded ?? new Set()
  )
  const replaceVariables = changes.changedVariables.size > 0 || changes.collectionsChanged
  if (replaceVariables) addVariableUsers(graph, changes, add)
  const orderKeys = siblingPositions(graph, records)
  stylePositions(graph, records, orderKeys)
  // Last, as every step above may add a layer inside a component the save leaves out.
  const isUnused = (id: string) => graph.closest(id, (node) => unused.has(node.id)) !== undefined
  for (const id of records) if (isUnused(id)) records.delete(id)
  const removed: GUID[] = []
  for (const [guid, nodeId] of archived.byGuid)
    if (!graph.nodes.has(nodeId) || isUnused(nodeId)) removed.push(stringToGuid(guid))
  for (const guid of archived.dropped) removed.push(stringToGuid(guid))
  return { records, orderKeys, removed, replaceVariables }
}

/** Components holding edited layers, by archive GUID, for finding the pages that use them. */
function editedComponents(
  graph: SceneGraph,
  changes: ArchiveChangeSummary,
  archived: ArchiveRecords
): string[] {
  const components = new Set<string>()
  for (const id of changes.touched) {
    const component = enclosingComponent(graph, id)
    const guid = component ? archived.byNode.get(component.id) : undefined
    if (guid) components.add(guid)
  }
  // A main component deleted since it loaded: pages not loaded yet may hold instances of it, and
  // loading them builds it again on the internal page, as Figma keeps it for them.
  for (const [sourceId, layerId] of readerCheckpoint(graph)?.componentIds ?? []) {
    if (!graph.nodes.has(layerId)) components.add(sourceId)
  }
  return [...components]
}

/**
 * Instances on pages not loaded yet still carry the overrides and sizes derived from their
 * components as saved. Loading those pages lets the edits reach them, and their records follow.
 */
async function loadComponentUsePages(
  graph: SceneGraph,
  archive: FigArchiveAccess,
  changes: ArchiveChangeSummary,
  archived: ArchiveRecords
): Promise<boolean> {
  const components = editedComponents(graph, changes, archived)
  if (components.length === 0) return false
  let loaded = false
  const pages = (await archive.componentPages(components)).flatMap((guid) => {
    const pageId = archived.byGuid.get(guid)
    return pageId && isReaderPagePending(graph, pageId) ? [pageId] : []
  })
  // A visible slot owner can restore a deleted main component to hidden storage before the
  // internal canvas itself needs to read the saved slot content.
  const internalPageRank = (id: string) => Number(graph.getNode(id)?.internalOnly ?? false)
  pages.sort((left, right) => internalPageRank(left) - internalPageRank(right))
  for (const pageId of pages) {
    if (!populateFigPage(graph, pageId)) continue
    loaded = true
    // As opening the page does: an instance holding a layer's copy twice cannot be written.
    graph.runOutsideEdits(() => repairDoubledCopies(graph, pageId))
  }
  return loaded
}

function writeRecords(
  setup: FigExportSetup,
  plan: RecordPlan,
  archivedIds: ReadonlySet<string>
): KiwiNodeChange[] | null {
  const { graph } = setup
  const canvasGuids = new Map(setup.canvasEntries.map((entry) => [entry.page.id, entry]))
  const slotContentRecords: KiwiNodeChange[] = []
  const options = {
    ...figExportRecordOptions(setup),
    slotContentRecords,
    orderKeys: plan.orderKeys,
    writeChildren: false
  }
  const depth = (id: string) => {
    let count = 0
    for (let node = graph.getNode(id); node?.parentId; node = graph.getNode(node.parentId)) count++
    return count
  }
  // Parents first, so a new parent has its GUID before its children name it.
  const ordered = [...plan.records].toSorted((left, right) => depth(left) - depth(right))
  const written: KiwiNodeChange[] = []
  const internal = setup.canvasEntries.find((entry) => entry.page.internalOnly)
  let internalWritten = false
  for (const id of ordered) {
    const node = graph.getNode(id)
    if (!node) continue
    // A content frame is a record of the internal canvas that only a whole write places, as
    // are a layer's keyframe tracks and presets.
    if (ownsSlotContent(graph, node) || hasMotion(node)) return null
    // A style is a record of the internal canvas, which a document without one gains.
    if (node.sharedStyleType !== null) {
      if (!internal) return null
      if (!internal.page.id && !internalWritten) written.push(internal.canvasNc)
      internalWritten = true
      appendAll(
        written,
        sceneNodeToKiwi(
          node,
          internal.canvasGuid,
          0,
          setup.localIdCounter,
          graph,
          setup.blobs,
          options
        )
      )
      continue
    }
    if (node.type === 'CANVAS') {
      const entry = canvasGuids.get(node.id)
      if (entry) written.push(entry.canvasNc)
      continue
    }
    const parent = node.parentId ? graph.getNode(node.parentId) : undefined
    if (!parent) continue
    const parentGuid =
      parent.type === 'CANVAS'
        ? canvasGuids.get(parent.id)?.canvasGuid
        : setup.nodeIdToGuid.get(parent.id)
    if (!parentGuid) return null
    const index = graph.getChildren(parent.id).findIndex((child) => child.id === node.id)
    appendAll(
      written,
      sceneNodeToKiwi(node, parentGuid, index, setup.localIdCounter, graph, setup.blobs, options)
    )
  }
  // An instance names its slot content by the content frame's GUID. A frame the archive holds
  // stays as saved, its layers records of their own; new content takes a whole write.
  const unsaved = slotContentRecords.some(
    (record) => !record.guid || !archivedIds.has(guidToString(record.guid))
  )
  return unsaved ? null : written
}

function variableRecords(
  setup: FigExportSetup,
  archiveInternalCanvas: boolean,
  unread: readonly FigUnreadVariable[]
): KiwiNodeChange[] {
  const internal = setup.canvasEntries.find((entry) => entry.page.internalOnly)
  if (!internal) return []
  const records: KiwiNodeChange[] = archiveInternalCanvas ? [] : [internal.canvasNc]
  appendVariableNodeChanges(
    setup.graph,
    records,
    internal.canvasGuid,
    setup.varIdToGuid,
    setup.modeIdToGuid,
    sequentialPositions(),
    unread
  )
  return records
}

/** The document record, under the archive's GUID for it. */
function documentRecord(setup: FigExportSetup, info: FigArchiveRecordInfo): KiwiNodeChange {
  const guid = info.documentId ? stringToGuid(info.documentId) : setup.docGuid
  return { ...setup.documentNc, guid }
}

/**
 * Writes an untouched copy's records as the patch writes the document's: each layer at the
 * position the archive saved, the document record, and every variable.
 */
function baselineWriter(info: FigArchiveRecordInfo): RecordWriter {
  return (graph, setup, records) => {
    const orderKeys = new Map<string, string>()
    for (const id of records) {
      const orderKey = graph.getNode(id)?.source.orderKey
      if (orderKey) orderKeys.set(id, orderKey)
    }
    const plan = { records: new Set(records), orderKeys, removed: [], replaceVariables: false }
    const written = writeRecords(setup, plan, new Set(info.recordIds))
    if (!written) return null
    const internalPage = graph.getPages(true).find((page) => page.internalOnly)
    return [
      documentRecord(setup, info),
      ...written,
      ...variableRecords(setup, !!internalPage, info.unreadVariables)
    ]
  }
}

async function buildPatch(
  source: SceneGraph,
  runtime: FigNodeChangeExportRuntime,
  info: FigArchiveRecordInfo,
  changes: ArchiveChangeSummary,
  archived: ArchiveRecords,
  withoutComments = false
): Promise<{
  patch: FigRecordPatch
  graph: SceneGraph
  images: Map<string, Uint8Array>
  imageNames: Map<string, string>
} | null> {
  // Serializing reads the document and writes nothing to it, so the records come from it directly.
  const graph = source
  const plan = planRecords(graph, changes, archived)
  // One table for this write and the archive copy's, so the same geometry has one index in both.
  const blobs = new FigBlobTable(Array.from({ length: info.blobCount }, () => new Uint8Array(0)))
  const setup = await prepareFigExport(graph, runtime, {
    nextLocalId: info.nextLocalId,
    blobs,
    recordOwners: archived.byGuid,
    archiveRecordIds: info.recordIds,
    archiveResourceIds: changes.resourceIds,
    unreadVariables: info.unreadVariables,
    withoutComments
  })
  const records = writeRecords(setup, plan, new Set(info.recordIds))
  if (!records) return null
  // The document's own fields, its plugin data among them, are written on the document record,
  // and so is leaving out comments the archive may hold.
  if (changes.documentChanged || changes.touched.has(graph.rootId) || withoutComments)
    records.unshift(documentRecord(setup, info))
  if (plan.replaceVariables) {
    const internalPage = graph.getPages(true).find((page) => page.internalOnly)
    const internal = setup.canvasEntries.find((entry) => entry.page.internalOnly)
    const canvasWritten = records.some((record) => record === internal?.canvasNc)
    for (const record of variableRecords(
      setup,
      !!internalPage || canvasWritten,
      info.unreadVariables
    ))
      records.push(record)
  }
  // Named before narrowing, so a field compares with the archive under the name Figma reads, and
  // from a copy, so the file stores the bytes each name was taken from.
  const images = new Map(graph.images)
  const imageNames = nameImagesForFigma(records, images)
  const narrowed = await narrowToChangedFields(
    graph,
    runtime,
    info,
    archived.byGuid,
    records,
    blobs,
    baselineWriter(info)
  )
  const content = keepCitedBlobs(narrowed, blobs.blobs.slice(info.blobCount), info.blobCount)
  if (!content) return null
  const { removed, replaceVariables } = plan
  return { graph, images, imageNames, patch: { ...content, removed, replaceVariables } }
}

const archiveImagesChecked = new WeakMap<FigArchiveAccess, Promise<boolean>>()

/**
 * Whether every image the archive `graph` was opened from holds is stored under the SHA-1 of its
 * bytes, the only name Figma reads. Archives OpenPencil wrote before image names were SHA-1 are
 * not, and records a save leaves untouched point at those names, so such a document is written
 * whole, which names every image as Figma needs, instead of reusing its archive. The archive
 * does not change, so it is checked once; a document with no archive has nothing to check.
 */
export function archiveImagesNamedForFigma(graph: SceneGraph): Promise<boolean> {
  const archive = figArchive(graph)
  if (!archive) return Promise.resolve(true)
  let checked = archiveImagesChecked.get(archive)
  if (!checked) {
    checked = archive.info().then(({ imageHashes }) =>
      imageHashes.every((name) => {
        const bytes = graph.images.get(name)
        return !bytes || computeImageHash(bytes) === name
      })
    )
    archiveImagesChecked.set(archive, checked)
  }
  return checked
}

/**
 * Write a document opened from a `.fig` as that archive with only its changed records
 * rewritten. The main thread serializes what changed; merging and compressing the rest happen
 * where the archive is held, the reader's worker in the browser. Null when the document did
 * not come from an archive, or changed in a way this path does not write. The archive streams
 * from where it is held, its unchanged images never copied into the page.
 */
export async function writePatchedFigFile(
  source: SceneGraph,
  runtime: FigNodeChangeExportRuntime,
  options: FigFileExtrasOptions = {}
): Promise<ReadableStream<Uint8Array> | null> {
  const archive = figArchive(source)
  const changes = archiveChanges(source)
  const loaded = archiveRecords(source)
  if (!archive || !changes || !loaded) return null
  // Pages loaded for the components add their records, so the map is read again after them.
  const records = (await loadComponentUsePages(source, archive, changes, loaded))
    ? archiveRecords(source)
    : loaded
  if (!records) return null
  const keptUsedUnloaded = await keptUsedOnUnloadedPages(source, {
    guidOf: (layerId) => records.byNode.get(layerId),
    pagesUsing: (guids) => archive.componentPages(guids),
    isUnloaded: (pageGuid) => {
      const pageId = records.byGuid.get(pageGuid)
      return pageId !== undefined && isReaderPagePending(source, pageId)
    }
  })
  const archived = { ...records, keptUsedUnloaded }
  const info = await archive.info()
  const built = await buildPatch(source, runtime, info, changes, archived, options.withoutComments)
  if (!built) return null
  const extras = await figFileExtras(built.graph, built.images, built.imageNames, options)
  const archivedImages = new Set(info.imageHashes.map((hash) => `images/${hash}`))
  return archive.patch(built.patch, {
    thumbnailPNG: extras.thumbnailPNG,
    metaJSON: extras.metaJSON,
    images: extras.images.filter((image) => !archivedImages.has(image.name)),
    compressionLevel: figCompressionLevel(source),
    kind: source.documentKind
  })
}
