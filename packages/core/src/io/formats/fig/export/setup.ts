import { partition } from 'es-toolkit'

import { figArchiveMetaJSON, type FigUnreadVariable } from '@open-pencil/fig'
import {
  applyVariableModes,
  buildComponentPropIndex,
  claimNewGuid,
  exportCanvasGuides,
  FigBlobTable,
  figImageEntries,
  importCanvasGuides,
  parseGuidOrNull,
  type FigNodeChangeExportRuntime,
  type GridTrackIds,
  makeCanvasNodeChange,
  makeDocumentNodeChange,
  savedGridTrackIds,
  savedPropertyCopyIds
} from '@open-pencil/fig/node-change'
import type { NodeChange } from '@open-pencil/kiwi/fig/codec'
import { guidToString, stringToGuid } from '@open-pencil/kiwi/fig/guid'
import type { PluginDataEntry, SceneGraph, SceneNode } from '@open-pencil/scene-graph'
import {
  mapTransitionVariables,
  readBehaviour,
  renameBehaviourProperties,
  withBehaviour
} from '@open-pencil/scene-graph/behaviours'
import { forEachInstanceOverride } from '@open-pencil/scene-graph/instances/overrides'
import {
  interactionClaimTargetIds,
  interactionTargetIds,
  recordedInteractionClaims
} from '@open-pencil/scene-graph/interactions'
import { hasMotion } from '@open-pencil/scene-graph/motion'
import { orderKeyBetween, siblingOrderKeys } from '@open-pencil/scene-graph/order-keys'
import type { GUID } from '@open-pencil/scene-graph/primitives'
import { ownsSlotContent } from '@open-pencil/scene-graph/slots'
import { appendAll } from '@open-pencil/std/arrays'

import { CANVAS_BG_COLOR } from '#core/constants'
import { getPageColor } from '#core/figma-api/page-backgrounds'
import { applyDocumentPluginData } from '#core/io/formats/fig/document-metadata'
import { documentThumbnailSubject, figThumbnailPageId } from '#core/io/formats/fig/thumbnail-page'
import { settleFontDigestMap } from '#core/kiwi/fig/node-change/font/digests'

import { claimMissingComponentGuids } from './missing-components'
import { renderFigThumbnail, type FigThumbnailOptions } from './thumbnail'
import { assignVariableGuid, assignVariableGuids, variableResourceIds } from './variables'

export type KiwiNodeChange = NodeChange & Record<string, unknown>

export type FigExportPage = ReturnType<SceneGraph['getPages']>[number]

export interface CanvasExportEntry {
  page: FigExportPage
  canvasGuid: GUID
  canvasNc: KiwiNodeChange
}

/** The name Figma gives a file it was not told the name of. */
const UNTITLED_FILE_NAME = 'Untitled'

/**
 * The GUID a layer without a `source.id` is saved under: its graph ID, which has Figma's
 * `sessionID:localID` shape and never changes, so later saves keep it. A layer opened from a
 * file has its record's GUID as its ID, so it keeps that record even when something, such as a
 * room's copy of it, cleared its `source.id`. Another layer that keeps the GUID as its
 * `source.id`, and GUIDs already written, win over it.
 */
function ownGuid(
  id: string,
  sourceOwners: ReadonlyMap<string, string>,
  assignedGuidValues: ReadonlySet<string>
): GUID | null {
  const guid = parseGuidOrNull(id)
  if (!guid) return null
  const key = `${guid.sessionID}:${guid.localID}`
  const owner = sourceOwners.get(key)
  return (owner !== undefined && owner !== id) || assignedGuidValues.has(key) ? null : guid
}

/**
 * Whether a layer was opened from a file. A style keeps an ID of its own in `source.id`, which
 * only names a saved record when it spells a GUID; one made by token import or paste does not.
 */
function savedFromFile(node: SceneNode): boolean {
  if (!node.source.id) return false
  return node.sharedStyleType === null || parseGuidOrNull(node.source.id) !== null
}

function assignOwnLayerGuids(
  graph: SceneGraph,
  sourceOwners: ReadonlyMap<string, string>,
  nodeIdToGuid: Map<string, GUID>,
  assignedGuidValues: Set<string>
): void {
  for (const node of graph.nodes.values()) {
    if (savedFromFile(node) || node.id === graph.rootId || nodeIdToGuid.has(node.id)) continue
    const guid = ownGuid(node.id, sourceOwners, assignedGuidValues)
    if (!guid) continue
    nodeIdToGuid.set(node.id, guid)
    assignedGuidValues.add(`${guid.sessionID}:${guid.localID}`)
  }
}

/**
 * The first local ID the counter can mint in sessions 0 and 1: past every reserved ID and every
 * ID that layers, their interactions, grid tracks, collections, modes, variables (deleted ones too), component
 * properties, and variants' copies of their sets' properties are saved under, or that a link to a
 * layer the document lacks still names. Only IDs within 31 bits count: the counter mints layers'
 * GUIDs too, which Figma drops past 31 bits, so a component property's GUID beyond them is
 * claimed instead and the counter steps over it (`claimNewGuid`).
 */
export function firstUnclaimedLocalId(graph: SceneGraph, reservedIds: Iterable<string>): number {
  const ids = [...reservedIds, ...savedPropertyCopyIds(graph), ...variableResourceIds(graph)]
  const addMissing = (targets: readonly string[]) => {
    for (const id of targets) if (!graph.nodes.has(id)) ids.push(id)
  }
  for (const node of graph.nodes.values()) {
    ids.push(node.source.id || node.id)
    if (node.source.fig.layout?.stackMode === 'GRID') appendAll(ids, savedGridTrackIds(node))
    for (const interaction of node.interactions) ids.push(interaction.id)
    addMissing(interactionTargetIds(node.interactions))
    forEachInstanceOverride(node.instanceOverrides, (_, field, value) => {
      for (const [id, claim] of recordedInteractionClaims(new Map([[field, value]]))) {
        ids.push(id)
        addMissing(interactionClaimTargetIds(claim))
      }
    })
  }
  let last = 0
  for (const id of ids) {
    const guid = parseGuidOrNull(id)
    if (guid && guid.sessionID <= 1) last = Math.max(last, guid.localID)
  }
  return last + 1
}

/** The layer that keeps each GUID as its `source.id`, by GUID. */
function layerSourceOwners(graph: SceneGraph): Map<string, string> {
  const owners = new Map<string, string>()
  for (const node of graph.nodes.values()) if (node.source.id) owners.set(node.source.id, node.id)
  return owners
}

/** The GUIDs layers keep from the file they were read from, which variables must not take. */
export function layerSourceGuids(graph: SceneGraph): Set<string> {
  const guids = new Set<string>()
  for (const node of graph.nodes.values()) {
    if (node.source.id) guids.add(node.source.id)
  }
  return guids
}

export function collectComponentPropertyIds(graph: SceneGraph): string[] {
  const ids = new Set<string>()
  for (const node of graph.getAllNodes()) {
    for (const definition of node.componentPropertyDefinitions) ids.add(definition.id)
    for (const reference of node.componentPropertyReferences) ids.add(reference.propertyId)
    for (const propertyId of Object.keys(node.componentPropertyAssignments)) ids.add(propertyId)
    for (const spec of node.variantPropSpecs) ids.add(spec.propDefId)
  }
  return [...ids]
}

/**
 * A property keeps the GUID it was read with, however large: Figma gives properties GUIDs past
 * 31 bits and reads them from a file or a paste, unlike a layer's. Records a save copies
 * unchanged, such as a set's saved definitions, name the property by that GUID. One that spells
 * no GUID, or that a layer or an earlier record already has, gets a new one. Writing into an
 * archive, it keeps that GUID too (`keepsTakenGuids`): records the write leaves alone name the
 * property by it, and Figma itself gives a property the GUID of a variable's mode. Both writers fill
 * the property GUIDs before they write a layer, those past 31 bits before they mint any GUID
 * (`partitionWholePropertyIds`), so nothing new takes a GUID a property keeps.
 */
export function assignComponentPropertyGuids(
  propertyIds: readonly string[],
  localIdCounter: { value: number },
  propertyIdToGuid: Map<string, GUID>,
  assignedGuidValues: Set<string>,
  nodeSourceGuidValues: Set<string>,
  { keepsTakenGuids = false } = {}
): void {
  for (const propertyId of propertyIds) {
    const kept = parseGuidOrNull(propertyId, { wholeParts: true })
    const isTaken = assignedGuidValues.has(propertyId) || nodeSourceGuidValues.has(propertyId)
    if (kept && (keepsTakenGuids || !isTaken)) {
      assignedGuidValues.add(propertyId)
      propertyIdToGuid.set(propertyId, kept)
      continue
    }
    const guid = assignVariableGuid(
      propertyId,
      localIdCounter,
      assignedGuidValues,
      nodeSourceGuidValues
    )
    propertyIdToGuid.set(propertyId, guid)
  }
}

/**
 * The property IDs that spell GUIDs past 31 bits, then the rest. A write assigns the first before
 * it mints any GUID: they lie beyond where the counter starts (`firstUnclaimedLocalId`), and no
 * canvas or variable keeps such a GUID. The rest follow variables, which keep a GUID both spell.
 */
export function partitionWholePropertyIds(propertyIds: readonly string[]) {
  return partition(
    propertyIds,
    (id) => parseGuidOrNull(id) === null && parseGuidOrNull(id, { wholeParts: true }) !== null
  )
}

/**
 * Behaviours bind component properties and, for a transition, variables by id, so they follow the
 * ids' new GUIDs. The renamed plugin data is written in place of the node's own, by a save and a
 * copy alike; the document keeps its ids.
 */
export function renamedBehaviourPluginData(
  graph: SceneGraph,
  propertyIdToGuid: Map<string, GUID>,
  varIdToGuid: Map<string, GUID>
): Map<string, PluginDataEntry[]> {
  const renameBy = (guids: Map<string, GUID>) => (id: string) => {
    const guid = guids.get(id)
    return guid ? guidToString(guid) : id
  }
  const renamed = new Map<string, PluginDataEntry[]>()
  for (const node of graph.getAllNodes()) {
    const behaviour = readBehaviour(node)
    if (!behaviour) continue
    const properties = renameBehaviourProperties(behaviour, renameBy(propertyIdToGuid))
    renamed.set(
      node.id,
      withBehaviour(node, mapTransitionVariables(properties, renameBy(varIdToGuid)))
    )
  }
  return renamed
}

function applyImportedCanvasFields(page: FigExportPage, canvasNc: KiwiNodeChange): void {
  if ('backgroundColor' in page.source.fig.rawNodeFields) {
    canvasNc.backgroundColor = structuredClone(page.source.fig.rawNodeFields.backgroundColor)
  }
  if ('backgroundPaints' in page.source.fig.rawNodeFields) {
    canvasNc.backgroundPaints = structuredClone(
      page.source.fig.rawNodeFields.backgroundPaints
    ) as NodeChange['backgroundPaints']
  }
  if (page.guides.length > 0) {
    const normalized = exportCanvasGuides(page.guides)
    const raw = page.source.fig.rawNodeFields.guides
    canvasNc.guides =
      Array.isArray(raw) && JSON.stringify(importCanvasGuides(raw)) === JSON.stringify(page.guides)
        ? structuredClone(raw)
        : normalized
  }
  if (!page.source.id) return
  if (!('pageType' in page.source.fig.rawNodeFields)) delete canvasNc.pageType
  const strokeJoin = page.source.fig.rawNodeFields.strokeJoin
  if (typeof strokeJoin === 'string') canvasNc.strokeJoin = strokeJoin
  const strokeWeight = page.source.fig.rawNodeFields.strokeWeight
  if (typeof strokeWeight === 'number') canvasNc.strokeWeight = strokeWeight
}

function buildCanvasEntries(
  graph: SceneGraph,
  pages: FigExportPage[],
  docGuid: GUID,
  localIdCounter: { value: number },
  nodeIdToGuid: Map<string, GUID>,
  assignedGuidValues: Set<string>,
  sourceOwners: ReadonlyMap<string, string>,
  keepsUnreadRecords: boolean
): { canvasEntries: CanvasExportEntry[]; internalCanvasGuid: GUID | null } {
  const canvasEntries: CanvasExportEntry[] = []
  let internalCanvasGuid: GUID | null = null
  // Pages keep the keys they were read with while those stay in order; a page added or moved
  // gets one between its neighbours', as Figma sorts pages by these keys.
  const orderKeys = siblingOrderKeys(pages.map((page) => page.source.orderKey))
  for (let p = 0; p < pages.length; p++) {
    const page = pages[p]
    const canvasGuid = (() => {
      if (!page.source.id) {
        return (
          ownGuid(page.id, sourceOwners, assignedGuidValues) ??
          claimNewGuid(0, localIdCounter, assignedGuidValues)
        )
      }

      const importedGuid = stringToGuid(page.source.id)
      const key = `${importedGuid.sessionID}:${importedGuid.localID}`

      if (!assignedGuidValues.has(key)) return importedGuid

      return claimNewGuid(0, localIdCounter, assignedGuidValues)
    })()
    // Advance counter past any source.id-derived GUID to prevent collisions
    // with subsequently generated variable/collection GUIDs.
    if (page.source.id && canvasGuid.sessionID === 0) {
      localIdCounter.value = Math.max(localIdCounter.value, canvasGuid.localID + 1)
    }
    nodeIdToGuid.set(page.id, canvasGuid)
    assignedGuidValues.add(`${canvasGuid.sessionID}:${canvasGuid.localID}`)
    if (page.internalOnly) internalCanvasGuid = canvasGuid

    const canvasNc = makeCanvasNodeChange(canvasGuid, docGuid, orderKeys[p], page.name, {
      backgroundOpacity: 1,
      backgroundColor: { ...CANVAS_BG_COLOR },
      backgroundEnabled: true
    })
    applyImportedCanvasFields(page, canvasNc)
    if (page.internalOnly) canvasNc.internalOnly = true
    canvasEntries.push({ page, canvasGuid, canvasNc })
  }

  const hasSharedStyles = [...graph.nodes.values()].some((node) => node.sharedStyleType !== null)
  const hasSlotContent = [...graph.nodes.values()].some((node) => ownsSlotContent(graph, node))
  // A layer's tracks and presets are written on the internal canvas.
  const writesMotion = [...graph.nodes.values()].some(hasMotion)
  const hasVariables = graph.variableCollections.size > 0 || keepsUnreadRecords
  if (
    (hasVariables || hasSharedStyles || hasSlotContent || writesMotion) &&
    internalCanvasGuid === null
  ) {
    internalCanvasGuid = claimNewGuid(0, localIdCounter, assignedGuidValues)
    canvasEntries.push({
      page: { id: '', name: 'Internal Only Canvas', internalOnly: true } as FigExportPage,
      canvasGuid: internalCanvasGuid,
      canvasNc: makeCanvasNodeChange(
        internalCanvasGuid,
        docGuid,
        orderKeyBetween(orderKeys.at(-1) ?? null, null),
        'Internal Only Canvas',
        { internalOnly: true }
      )
    })
  }

  return { canvasEntries, internalCanvasGuid }
}

/** GUID maps, caches and canvases one write shares across every record it serializes. */
export interface FigExportSetup {
  graph: SceneGraph
  runtime: FigNodeChangeExportRuntime
  docGuid: GUID
  documentNc: KiwiNodeChange
  localIdCounter: { value: number }
  blobs: FigBlobTable
  pages: FigExportPage[]
  canvasEntries: CanvasExportEntry[]
  internalCanvasGuid: GUID | null
  nodeIdToGuid: Map<string, GUID>
  assignedGuidValues: Set<string>
  missingComponents: ReadonlySet<string>
  varIdToGuid: Map<string, GUID>
  modeIdToGuid: Map<string, GUID>
  propertyIdToGuid: Map<string, GUID>
  /** The GUID each variant's copy of a set property is written with, by variant and property. */
  propertyCopyGuids: Map<string, GUID>
  /** The IDs grids' tracks are written with, shared by every record that names them. */
  gridTrackIds: GridTrackIds
  fontDigestMap: Map<string, Uint8Array>
  componentPropertyDefinitionsById: ReturnType<typeof buildComponentPropIndex>
  pluginDataOverrides: ReadonlyMap<string, PluginDataEntry[]>
  recordOwners?: ReadonlyMap<string, string>
}

export interface FigExportSetupOptions {
  /** Saved identities on pages that may not be loaded, which nothing else may claim. */
  archiveRecordIds?: readonly string[]
  /** The first local ID a new GUID may take, above every GUID the target archive holds. */
  nextLocalId?: number
  /**
   * The blobs the write adds to, after the target archive's so the indices of new blobs follow
   * theirs; writes that share it give the same bytes the same index.
   */
  blobs?: FigBlobTable
  /**
   * The layer each archive GUID belongs to; only that layer writes the archive's record. Writing
   * into an archive preserves new layers' numeric graph IDs when unclaimed across all pages;
   * incompatible or colliding IDs fall back to counter GUIDs past the archive's reserved range.
   */
  recordOwners?: ReadonlyMap<string, string>
  /** Writing into an archive: the variables, collections and modes it holds keep their GUIDs. */
  archiveResourceIds?: ReadonlySet<string>
  /** Records the document never read, which the write keeps, so nothing new takes their GUIDs. */
  unreadVariables?: readonly FigUnreadVariable[]
  /** Leaves the document's comments out of its record. */
  withoutComments?: boolean
}

/**
 * The shared state of one write. The last await before the records: after it every record comes
 * from one synchronous pass over the document, and the font digests cover what that pass reads.
 */
export async function prepareFigExport(
  graph: SceneGraph,
  runtime: FigNodeChangeExportRuntime,
  options: FigExportSetupOptions = {}
): Promise<FigExportSetup> {
  const fontDigestMap = await settleFontDigestMap(graph)
  const docGuid = { sessionID: 0, localID: 0 }
  const localIdCounter = { value: 2 }

  const documentNc = makeDocumentNodeChange(docGuid, graph.documentColorSpace)
  const rootNode = graph.getNode(graph.rootId)
  if (rootNode) Object.assign(documentNc, rootNode.source.fig.rawNodeFields)
  applyDocumentPluginData(documentNc, graph, { withoutComments: options.withoutComments })

  const pages = graph.getPages(true)
  const nodeIdToGuid = new Map<string, GUID>()
  const assignedGuidValues = new Set<string>()
  // No layer takes the document's GUID, which an imported "0:0" would, or an unread record's.
  assignedGuidValues.add(`${docGuid.sessionID}:${docGuid.localID}`)
  for (const {
    record: { guid }
  } of options.unreadVariables ?? [])
    if (guid) assignedGuidValues.add(guidToString(guid))
  const varIdToGuid = new Map<string, GUID>()
  const modeIdToGuid = new Map<string, GUID>()
  const propertyIdToGuid = new Map<string, GUID>()

  const nodeSourceGuidValues = layerSourceGuids(graph)
  const sourceOwners = layerSourceOwners(graph)
  const archiveRecordIds = new Set(options.archiveRecordIds)
  const propertyIds = collectComponentPropertyIds(graph)
  // Before any canvas, variable or layer takes a counter GUID, so none collides with a reserved one.
  localIdCounter.value = Math.max(
    localIdCounter.value,
    firstUnclaimedLocalId(graph, [...propertyIds, ...assignedGuidValues]),
    options.nextLocalId ?? 0
  )
  const keptResourceIds = new Set(
    [...propertyIds, ...variableResourceIds(graph)].filter((id) => !nodeSourceGuidValues.has(id))
  )
  const missingComponents = claimMissingComponentGuids(
    graph,
    assignedGuidValues,
    keptResourceIds,
    archiveRecordIds,
    options.recordOwners
  )
  const [wholePropertyIds, laterPropertyIds] = partitionWholePropertyIds(propertyIds)
  const propertyGuidRules = { keepsTakenGuids: options.archiveRecordIds !== undefined }
  assignComponentPropertyGuids(
    wholePropertyIds,
    localIdCounter,
    propertyIdToGuid,
    assignedGuidValues,
    nodeSourceGuidValues,
    propertyGuidRules
  )

  const { canvasEntries, internalCanvasGuid } = buildCanvasEntries(
    graph,
    pages,
    docGuid,
    localIdCounter,
    nodeIdToGuid,
    assignedGuidValues,
    sourceOwners,
    !!options.unreadVariables?.length
  )
  // Archive records keep their GUIDs: claim them before any copy that kept one can.
  for (const [guid, nodeId] of options.recordOwners ?? []) {
    if (nodeIdToGuid.has(nodeId) || !graph.nodes.has(nodeId)) continue
    nodeIdToGuid.set(nodeId, stringToGuid(guid))
    assignedGuidValues.add(guid)
  }

  // Assign variable GUIDs AFTER canvas entries so that source.id-derived
  // canvas GUIDs don't collide with generated variable GUIDs.
  const archived = options.archiveResourceIds
  assignVariableGuids(
    graph,
    localIdCounter,
    varIdToGuid,
    modeIdToGuid,
    assignedGuidValues,
    nodeSourceGuidValues,
    archived
      ? (id) =>
          archived.has(id) ||
          (!archiveRecordIds.has(id) && ownGuid(id, sourceOwners, assignedGuidValues) !== null)
      : undefined
  )

  assignComponentPropertyGuids(
    laterPropertyIds,
    localIdCounter,
    propertyIdToGuid,
    assignedGuidValues,
    nodeSourceGuidValues,
    propertyGuidRules
  )
  // Pages set modes as layers do, through the collection and mode GUIDs just assigned.
  for (const { page, canvasNc } of canvasEntries) {
    const node = graph.getNode(page.id)
    if (node) applyVariableModes({ graph, varIdToGuid, modeIdToGuid }, node, canvasNc)
  }
  const pluginDataOverrides = renamedBehaviourPluginData(graph, propertyIdToGuid, varIdToGuid)
  assignOwnLayerGuids(graph, sourceOwners, nodeIdToGuid, assignedGuidValues)

  return {
    graph,
    runtime,
    docGuid,
    documentNc,
    localIdCounter,
    blobs: options.blobs ?? new FigBlobTable(),
    pages,
    canvasEntries,
    internalCanvasGuid,
    nodeIdToGuid,
    assignedGuidValues,
    missingComponents,
    varIdToGuid,
    modeIdToGuid,
    propertyIdToGuid,
    propertyCopyGuids: new Map<string, GUID>(),
    gridTrackIds: new Map(),
    fontDigestMap,
    componentPropertyDefinitionsById: buildComponentPropIndex(graph),
    pluginDataOverrides,
    recordOwners: options.recordOwners
  }
}

/** The serializer options a setup's records share. */
export function figExportRecordOptions(setup: FigExportSetup) {
  return {
    nodeIdToGuid: setup.nodeIdToGuid,
    fontDigestMap: setup.fontDigestMap,
    varIdToGuid: setup.varIdToGuid,
    assignedGuidValues: setup.assignedGuidValues,
    missingComponents: setup.missingComponents,
    componentPropertyDefinitionsById: setup.componentPropertyDefinitionsById,
    modeIdToGuid: setup.modeIdToGuid,
    propertyIdToGuid: setup.propertyIdToGuid,
    propertyCopyGuids: setup.propertyCopyGuids,
    gridTrackIds: setup.gridTrackIds,
    pluginDataOverrides: setup.pluginDataOverrides,
    recordOwners: setup.recordOwners,
    runtime: setup.runtime
  }
}

export interface FigFileExtras {
  thumbnailPNG: Uint8Array
  metaJSON: string
  images: Array<{ name: string; data: Uint8Array }>
}

/** The `exported_at` a written `meta.json` records: 1980-01-01, as the archive's entries do. */
const FIG_EXPORTED_AT = new Date(Date.UTC(1980, 0, 1))

export interface FigFileExtrasOptions extends FigThumbnailOptions {
  /** The page the thumbnail shows; the cover page when absent. */
  pageId?: string
  /** The name `meta.json` records for the file. */
  documentName?: string
  /**
   * Leaves the document's comments out of the file, for a server that keeps them itself, as
   * Cloud does; the file is then never the opened archive as it was.
   */
  withoutComments?: boolean
}

/**
 * The thumbnail, metadata and images a written `.fig` carries besides its records, the images
 * under the names `nameImagesForFigma` gave them in those records. `images` is the copy of the
 * document's images those names were taken from: a still frame redrawn while the file is written
 * replaces its bytes under the same name, so reading the document's images here could store new
 * bytes under the SHA-1 of the old.
 */
export async function figFileExtras(
  graph: SceneGraph,
  images: ReadonlyMap<string, Uint8Array>,
  imageNames: ReadonlyMap<string, string>,
  options: FigFileExtrasOptions
): Promise<FigFileExtras> {
  // Internal pages hold library data, not anything a person drew, so the thumbnail skips them.
  const subject = documentThumbnailSubject(
    graph,
    options.pageId ?? figThumbnailPageId(graph.getPages())
  )
  const thumbnail = await renderFigThumbnail(graph, subject, options)
  const metaJSON = figArchiveMetaJSON({
    fileName: options.documentName || UNTITLED_FILE_NAME,
    backgroundColor: getPageColor(subject ? graph.getNode(subject.pageId) : undefined),
    thumbnailSize: thumbnail.size,
    renderCoordinates: thumbnail.region,
    // A fixed time rather than the time of the write, so the same document writes the same bytes.
    exportedAt: FIG_EXPORTED_AT
  })
  return {
    thumbnailPNG: thumbnail.png,
    metaJSON,
    images: figImageEntries(images, imageNames)
  }
}
