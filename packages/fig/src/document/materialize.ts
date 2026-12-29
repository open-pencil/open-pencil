import type { NodeChange } from '@open-pencil/kiwi/fig/codec'
import { guidToString } from '@open-pencil/kiwi/fig/guid'
import {
  generateId,
  SceneGraph,
  type SceneNode,
  type VectorNetwork
} from '@open-pencil/scene-graph'
import { isInstanceLayerId, takeOverrideValuesFromLayers } from '@open-pencil/scene-graph/instances'
import { SHAPE_ADDRESS } from '@open-pencil/scene-graph/motion'
import { OPEN_PENCIL_PLUGIN_DATA } from '@open-pencil/scene-graph/plugin-data'
import { internalCanvas } from '@open-pencil/scene-graph/shared-styles'
import { remapStyleRunReferences } from '@open-pencil/scene-graph/text'

import { createGeneratedLinks } from '../instance-overrides/generated-frames'
import {
  reconcileLiveComponentEdits,
  syncSourceLayers
} from '../instance-overrides/live-component-edits'
import { materializeInstance, recordOwnedSlots } from '../instance-overrides/materialize-instance'
import type {
  InstanceOccurrence,
  InterpretInstanceOptions
} from '../instance-overrides/occurrence/types'
import { slotContentLayers } from '../instance-overrides/slot-records'
import {
  reconcileOccurrenceStructure,
  mapMaterializedComponentNodes,
  mapInstanceSourceChildren,
  type MaterializedComponentOccurrence
} from '../instance-overrides/source-children'
import { nodeChangeToLayer } from '../node-change'
import { readGeneratedFrame } from '../node-change/generated/codecs'
import { gridParentRecord } from '../node-change/grid/read'
import {
  keyframeTracksOf,
  MOTION_RECORD_TYPES,
  motionPresetsOf,
  type KeyframeTrackLookup,
  type MotionPresetLookup
} from '../node-change/motion'
import { extractShapeTrack, readNodeChangePluginData } from '../node-change/plugin-data'
import { linkSlideAnimations } from '../node-change/slides'
import { applyDocumentEffectBindings } from './bindings/effects'
import { applyDocumentLayoutBindings } from './bindings/layout'
import { applyDocumentPaintBindings } from './bindings/paint'
import type { BindingReferenceDiagnostic } from './bindings/references'
import { applyDocumentTextStyleBindings } from './bindings/style'
import { applyDocumentValueBindings } from './bindings/values'
import { foldVariantPropertyCopies, type PropertyCopies } from './component/links'
import { keepMissingComponent, missingComponentProps } from './component/missing'
import { linkComponentPropertyValues, resolveVariantPropertyValues } from './component/values'
import type { ComponentConstruction } from './components'
import { applyDocumentMetadata } from './metadata'
import { createArchiveDocumentReader, createDocumentReader } from './read'
import { mergeSavedOrder } from './saved-order'
import { restoreBakedShaderEffects } from './shaders/effects'
import {
  materializeVariableResources,
  type UnsupportedVariableExpressionDiagnostic
} from './variables'
import { recordMapWrites } from './writes'

export interface DocumentAssemblyOptions extends InterpretInstanceOptions {
  /** Restrict scene population to these source pages plus required component ownership. */
  pageIds?: ReadonlySet<string>
  images?: ReadonlyMap<string, Uint8Array>
  /** A resource record the materializer does not convert; acknowledged rather than dropped. */
  onUnsupportedResource?: (resource: NodeChange) => void
  /** Explicitly preserve expression-valued variables without evaluating them. */
  onUnsupportedVariableExpression?: (diagnostic: UnsupportedVariableExpressionDiagnostic) => void
  /**
   * A variable of a type OpenPencil does not model, such as PAINT: left out, and kept in the file
   * by a save that has the archive. Without it, such a variable refuses the file.
   */
  onUnsupportedVariableType?: (resource: NodeChange) => void
  onUnresolvedBinding?: (diagnostic: BindingReferenceDiagnostic) => void
}

/** Assemble every page of an archive into one graph. */
export function materializeDocument(
  changes: readonly NodeChange[],
  blobs: Uint8Array[] = [],
  options: DocumentAssemblyOptions = {}
): AssemblyState {
  return materializeReader(createDocumentReader(changes, options.pageIds), blobs, options)
}

/**
 * Own parsed archive records; do not create a second full source tree. The graph's images and
 * videos are views of `bytes`, which nothing may write to afterwards.
 */
export function materializeFigArchive(
  bytes: ArrayBuffer,
  options: DocumentAssemblyOptions = {}
): AssemblyState {
  const archive = createArchiveDocumentReader(bytes, options.pageIds)
  return materializeReader(archive.reader, archive.blobs, withArchiveMedia(options, archive))
}

export interface ReaderAssemblyOptions extends DocumentAssemblyOptions {
  archiveImages?: ReadonlyArray<[string, Uint8Array]>
  archiveVideos?: ReadonlyArray<[string, Uint8Array]>
}

export function withArchiveMedia(
  options: DocumentAssemblyOptions,
  archive: { images: Array<[string, Uint8Array]>; videos: Array<[string, Uint8Array]> }
): ReaderAssemblyOptions {
  const archiveImages = options.images ? undefined : archive.images
  return { ...options, archiveImages, archiveVideos: archive.videos }
}

export interface AssemblyState {
  graph: SceneGraph
  nextImportedId: number
  /** Every GUID the archive's records keep, on pages loaded or not; minted ids skip them. */
  recordIds: ReadonlySet<string>
  sources: Map<string, string>
  components: Map<string, MaterializedComponentOccurrence>
  componentIds: Map<string, string>
  savedSizeNodes: Set<string>
  /** Component property types by definition id, carried across page loads. */
  definitionTypes?: Map<string, string>
  /** A variant's copies of its set's properties, read from its record by GUID. */
  propertyCopies: (sourceId: string) => PropertyCopies
  /** A keyframe track's records by the track's GUID, which animated layers name. */
  keyframeTrack: KeyframeTrackLookup
  /** A motion preset instance's records by its GUID, which layers applying it name. */
  motionPreset: MotionPresetLookup
}

/**
 * Forgets components the user deleted since a load built them, as a resumed session never
 * restores them, so a page whose instances need one builds it again.
 */
function forgetDeletedComponents({ graph, components }: AssemblyState): void {
  for (const [sourceId, component] of components) {
    if (!graph.getNode(component.materialized.root.id)) components.delete(sourceId)
  }
}

/** The page and layers above a layer and the layer itself, outermost first. */
function layerPath(graph: SceneGraph, layerId: string): string[] {
  const path = [layerId]
  let parent = graph.getNode(layerId)?.parentId
  while (parent && parent !== graph.rootId) {
    path.unshift(parent)
    parent = graph.getNode(parent)?.parentId
  }
  return path
}

/** Definition types already in the graph; only needed once, or after a resume. */
function seedDefinitionTypes(graph: SceneGraph): Map<string, string> {
  const types = new Map<string, string>()
  for (const node of graph.getAllNodes())
    for (const definition of node.componentPropertyDefinitions)
      types.set(definition.id, definition.type)
  return types
}

/**
 * The next id the import mints for a layer with no record of its own, such as a copy inside an
 * instance. It skips every GUID the archive's records keep, so a page loaded later still finds
 * its layers' GUIDs free.
 */
function mintImportedId(state: Pick<AssemblyState, 'nextImportedId' | 'recordIds'>): string {
  let id: string
  do id = `0:${state.nextImportedId++}`
  while (state.recordIds.has(id))
  return id
}

/**
 * A graph whose root takes the document record's GUID and whose first page an imported id, and
 * every later entity the production allocator's. The graph keeps its generator for life, and a
 * closure keeps every variable its scope shares with other closures, so the generator lives
 * here, away from the archive reader.
 */
function createImportedGraph(
  rootId: string | undefined,
  recordIds: ReadonlySet<string>
): { graph: SceneGraph; nextImportedId: number } {
  let initializing = true
  let root = rootId
  const counter = { nextImportedId: 1, recordIds }
  const graph = new SceneGraph(() => {
    if (!initializing) return generateId()
    const id = root ?? mintImportedId(counter)
    root = undefined
    return id
  })
  initializing = false
  return { graph, nextImportedId: counter.nextImportedId }
}

/**
 * The root's id: the one OpenPencil saved it under, or else the document record's GUID, which
 * Figma always saves as `0:0`.
 */
function documentRootId(document: NodeChange, recordIds: ReadonlySet<string>): string | undefined {
  const saved = readNodeChangePluginData(document, OPEN_PENCIL_PLUGIN_DATA.documentId)
  if (saved && !recordIds.has(saved)) return saved
  return document.guid && guidToString(document.guid)
}

function createAssemblyState(
  reader: ReturnType<typeof createDocumentReader>,
  options: ReaderAssemblyOptions
): AssemblyState {
  // Layers take their records' GUIDs and the rest counter ids, the same on every run, for CLI
  // inspection, patches, and rooms. Authored entities use the production allocator even when
  // created in a previously imported graph.
  const document = reader.documentRecord
  const { recordIds } = reader
  const imported = createImportedGraph(document && documentRootId(document, recordIds), recordIds)
  const { graph } = imported
  const state: AssemblyState = {
    graph,
    nextImportedId: imported.nextImportedId,
    recordIds,
    sources: new Map(),
    components: new Map(),
    componentIds: new Map(),
    savedSizeNodes: new Set(),
    propertyCopies: (sourceId) => reader.propertyCopies(sourceId),
    keyframeTrack: (trackId) => reader.keyframeTrack(trackId),
    motionPreset: (instanceId) => reader.motionPreset(instanceId)
  }
  applyDocumentMetadata(graph, document)
  for (const [hash, bytes] of options.images ?? []) graph.images.set(hash, bytes.slice())
  for (const [hash, bytes] of options.archiveImages ?? []) {
    graph.images.set(hash, bytes)
  }
  graph.videos = new Map(options.archiveVideos)
  graph.applyImportedStateDuring(
    () =>
      materializeVariableResources(graph, reader.resources, {
        onUnsupported: options.onUnsupportedResource,
        onUnsupportedExpression: options.onUnsupportedVariableExpression,
        onUnsupportedType: options.onUnsupportedVariableType
      }),
    () => mintImportedId(state)
  )
  for (const page of graph.getPages()) graph.deleteNode(page.id)
  return state
}

/**
 * Syncing an edited graph's new instances copies their component's sizes over the sizes Figma
 * derived for them, such as a field filling its resized instance. Puts the derived sizes back,
 * except along an axis whose component layer was edited live, which syncing rightly carried over:
 * the layer an owning instance maps it to, or its own component.
 */
function restoreDerivedSizes(
  graph: SceneGraph,
  derivedSizes: ReadonlyMap<string, { width: number; height: number }>
): void {
  graph.preserveSourceMetadataDuring(() => {
    for (const [id, size] of derivedSizes) {
      const node = graph.getNode(id)
      if (!node) continue
      const edited = new Set(
        syncSourceLayers(graph, node).flatMap((layer) => layer.source.editedFields)
      )
      const updates: Partial<SceneNode> = {}
      if (node.width !== size.width && !edited.has('width')) updates.width = size.width
      if (node.height !== size.height && !edited.has('height')) updates.height = size.height
      if (Object.keys(updates).length > 0) graph.updateNode(id, updates)
    }
  })
}

/** How a page load joins a graph that earlier loads built. */
export interface PageLoad {
  /** The graph may hold edits made since the file loaded, which new instances must take. */
  edited: boolean
  onProgress?: () => void
  /** Pages earlier loads read, where a main component deleted since is not built again. */
  loadedPageIds?: ReadonlySet<string>
}

/** Materialize what a reader selected into a new graph, or into `previous` for a page load. */
export function materializeReader(
  reader: ReturnType<typeof createDocumentReader>,
  blobs: Uint8Array[],
  options: ReaderAssemblyOptions,
  previous?: AssemblyState,
  load: PageLoad = { edited: false }
): AssemblyState {
  for (const diagnostic of reader.bindingDiagnostics) {
    if (!options.onUnresolvedBinding)
      throw new Error(`Unresolved binding ${diagnostic.sourceId}: ${diagnostic.field}`)
    options.onUnresolvedBinding(diagnostic)
  }
  // Reading a large page and the components it places takes a while on its own.
  const readOptions = load.onProgress ? { ...options, onProgress: load.onProgress } : options
  const pages = reader.pages.map((page) => reader.readPage(page.id, readOptions))
  const state = previous ?? createAssemblyState(reader, options)
  forgetDeletedComponents(state)
  const plan = reader.planComponents(pages, readOptions, (id) => state.components.has(id))
  return state.graph.applyImportedStateDuring(
    () => materializeReaderInto(pages, plan, blobs, state, load),
    () => mintImportedId(state)
  )
}

/** The instances a definition holds itself, not those inside its instances or nested definitions. */
function definitionInstances(
  occurrence: InstanceOccurrence,
  nodes: ReadonlyMap<InstanceOccurrence, SceneNode>
): string[] {
  return occurrence.children.flatMap((child) => {
    if (child.properties.type === 'SYMBOL') {
      return []
    }
    if (child.mainComponentId === null) {
      return definitionInstances(child, nodes)
    }
    return nodes.get(child)?.id ?? []
  })
}

/**
 * The layers a pass creates, recorded as it creates them: telling them apart by the layers the
 * graph held before would copy every layer id of the document for each page it loads.
 */
interface PassLayers {
  /** Whether the graph held the layer before this pass, as `mergeSavedOrder` reads it. */
  has(id: string): boolean
  /** The layers this pass created, in the order it created them. */
  created(): SceneNode[]
}

function materializeReaderInto(
  pages: InstanceOccurrence[],
  plan: ComponentConstruction[],
  blobs: Uint8Array[],
  state: AssemblyState,
  load: PageLoad
): AssemblyState {
  const writes = recordMapWrites(state.graph.nodes)
  const layers: PassLayers = {
    has: (id) => writes.prior.get(id)?.had !== false,
    created: () => writes.added().flatMap((id) => state.graph.getNode(id) ?? [])
  }
  try {
    return assembleReader(pages, plan, blobs, state, load, layers)
  } finally {
    writes.stop()
  }
}

function assembleReader(
  pages: InstanceOccurrence[],
  plan: ComponentConstruction[],
  blobs: Uint8Array[],
  state: AssemblyState,
  { edited, onProgress, loadedPageIds }: PageLoad,
  layers: PassLayers
): AssemblyState {
  const { graph, sources, components, savedSizeNodes, componentIds } = state
  const layoutScales = new Map<string, number>()
  const links = createGeneratedLinks()
  const savedPlacements = new Set<string>()
  /** The sizes Figma derived for this pass's instance layers, as materialized. */
  const derivedSizes = new Map<string, { width: number; height: number }>()
  const rememberRecords = (nodes: ReadonlyMap<InstanceOccurrence, SceneNode>): void => {
    for (const [occurrence, node] of nodes) {
      keepMissingComponent(graph, node, occurrence, blobs)
      links.add(node, occurrence.properties)
      if (occurrence.derivedSize) {
        savedSizeNodes.add(node.id)
        derivedSizes.set(node.id, { width: node.width, height: node.height })
      }
      if (occurrence.derivedPlacement) savedPlacements.add(node.id)
      if (occurrence.layoutScale !== undefined) layoutScales.set(node.id, occurrence.layoutScale)
    }
  }
  /** A record's layer keeps the record's GUID, unless a layer has it already: a repeated record. */
  const recordId = ({ sourceId }: InstanceOccurrence): string | undefined =>
    graph.isEntityIdTaken(sourceId) ? undefined : sourceId
  /** Slides, whose records name the layers they animate. */
  const slides: NodeChange[] = []
  /**
   * The keyframe tracks and presets a layer's record names, read from the records apart from it
   * that hold them.
   */
  const motion = (record: NodeChange, own: VectorNetwork | null): Partial<SceneNode> => {
    const keyframeTracks = keyframeTracksOf(record, state.keyframeTrack)
    const shape = extractShapeTrack(record, own)
    if (shape) keyframeTracks[SHAPE_ADDRESS] = shape
    const motionPresets = motionPresetsOf(record, state.motionPreset)
    return {
      ...(Object.keys(keyframeTracks).length > 0 && { keyframeTracks }),
      ...(motionPresets.length > 0 && { motionPresets })
    }
  }
  const gridShellRecords = new Map<string, NodeChange>()
  const createShells = (
    occurrence: InstanceOccurrence,
    parentId: string,
    parent?: NodeChange
  ): void => {
    if (occurrence.mainComponentId !== null) return
    // Keyframes and presets are read into the layers they animate, never as layers.
    if (MOTION_RECORD_TYPES.has(occurrence.properties.type ?? '')) return
    const existingId = sources.get(occurrence.sourceId)
    if (existingId) {
      const grid =
        graph.getNode(existingId)?.layoutMode === 'GRID' ? occurrence.properties : undefined
      if (grid) gridShellRecords.set(occurrence.sourceId, grid)
      for (const child of occurrence.children) createShells(child, existingId, grid)
      return
    }
    const { nodeType, props } = nodeChangeToLayer(occurrence.properties, blobs, 'source', parent)
    const grid = gridParentRecord(occurrence, props)
    if (grid) gridShellRecords.set(occurrence.sourceId, grid)
    Object.assign(props, motion(occurrence.properties, props.vectorNetwork ?? null))
    Object.assign(props, missingComponentProps(occurrence))
    if (nodeType === 'DOCUMENT' || nodeType === 'VARIABLE')
      throw new Error(`Unsupported scene type ${nodeType}`)
    const id = recordId(occurrence)
    const node = id
      ? graph.createNodeWithId(id, nodeType, parentId, props)
      : graph.createNode(nodeType, parentId, props)
    sources.set(occurrence.sourceId, node.id)
    keepMissingComponent(graph, node, occurrence, blobs)
    if (node.type === 'COMPONENT') componentIds.set(occurrence.sourceId, node.id)
    readGeneratedFrame(graph, node, occurrence.properties, blobs)
    links.add(node, occurrence.properties)
    if (node.type === 'SLIDE') slides.push(occurrence.properties)
    for (const child of occurrence.children) createShells(child, node.id, grid)
  }
  for (const page of pages) createShells(page, graph.rootId)
  /**
   * Instances a load into an edited graph must sync with their components, which may have
   * changed live since the file loaded. Only this load's new instances: syncing a whole
   * component would copy its sizes over the sizes Figma derived for instances placed earlier.
   */
  const resync = new Set<string>()
  /**
   * Slot content keeps the records it came from: the first layer built for one keeps it, and
   * copies get their own. An instance keeps the slot assignments none of its layers shows.
   */
  const keepSlotContentRecords = (
    occurrence: InstanceOccurrence,
    nodes: ReadonlyMap<InstanceOccurrence, SceneNode>
  ): void => {
    const { records, hidden } = slotContentLayers(occurrence, nodes)
    for (const [record, layer] of records) if (!sources.has(record)) sources.set(record, layer)
    for (const [layer, assignments] of hidden) {
      const node = graph.getNode(layer)
      if (node) node.source.fig.hiddenSlotAssignments = structuredClone(assignments)
    }
  }
  const buildComponent = (item: ComponentConstruction): void => {
    if (edited) reconcileOccurrenceStructure(item.occurrence, graph, components)
    // A main component deleted from a loaded page, which instances this load places still use,
    // is built on the internal page, where Figma keeps one for its instances. One whose page has
    // not loaded yet goes back in its place, as any missing layer does.
    const deletedLayer = componentIds.get(item.sourceId)
    const deleted =
      deletedLayer !== undefined &&
      !graph.getNode(deletedLayer) &&
      loadedPageIds?.has(item.pageSourceId) === true
    const formerParentId = sources.get(item.parentSourceId)
    const parentId = deleted ? internalCanvas(graph).id : formerParentId
    if (!parentId) throw new Error(`Unmaterialized component parent ${item.parentSourceId}`)
    const existingNodes = new Map<InstanceOccurrence, SceneNode>()
    /** Definitions an earlier step built inside this one: they keep the layers they have. */
    const nested: Array<[InstanceOccurrence, MaterializedComponentOccurrence]> = []
    /** Places built again for records no layer holds, whose new layers take those records. */
    const missing: InstanceOccurrence[] = []
    const collectExisting = (node: InstanceOccurrence, parent: string | undefined): void => {
      const id = sources.get(node.sourceId)
      const layer = id ? graph.getNode(id) : undefined
      // A layer moved live to another parent stays there with its record, so its place here is
      // built again as a new layer, like a missing layer's.
      const existing = layer?.parentId === parent ? layer : undefined
      if (existing) existingNodes.set(node, existing)
      else if (!layer) missing.push(node)
      // A definition deleted since it was built is built again, like any missing layer.
      const component =
        existing && node.properties.type === 'SYMBOL' ? components.get(node.sourceId) : undefined
      if (component) nested.push([node, component])
      else if (node.mainComponentId === null) {
        for (const child of node.children) collectExisting(child, existing?.id)
      }
    }
    collectExisting(item.occurrence, parentId)
    const built = materializeInstance(graph, parentId, item.occurrence, componentIds, {
      blobs,
      motion,
      parentRecord: gridShellRecords.get(item.parentSourceId),
      sourceChildren: mapInstanceSourceChildren(item.occurrence, components),
      existingNodes,
      recordId
    })
    rememberRecords(built.nodes)
    for (const node of missing) {
      const layer = built.nodes.get(node)
      if (layer) sources.set(node.sourceId, layer.id)
    }
    if (deleted && formerParentId) built.root.deletedFrom = layerPath(graph, formerParentId)
    if (edited) {
      reconcileLiveComponentEdits(graph, built)
      for (const id of definitionInstances(item.occurrence, built.nodes)) resync.add(id)
    }
    // Linking and checkpoints address a nested definition's layers through this tree too.
    const nodes = new Map(built.nodes)
    for (const [node, component] of nested) {
      for (const [occurrence, layer] of mapMaterializedComponentNodes(node, component)) {
        nodes.set(occurrence, layer)
      }
    }
    const materialized = { root: built.root, nodes }
    keepSlotContentRecords(item.occurrence, built.nodes)
    components.set(item.sourceId, { occurrence: item.occurrence, materialized })
    componentIds.set(item.sourceId, materialized.root.id)
    sources.set(item.sourceId, materialized.root.id)
  }
  for (const item of plan) {
    onProgress?.()
    if (!components.has(item.sourceId)) buildComponent(item)
  }
  const populateInstances = (occurrence: InstanceOccurrence): void => {
    if (occurrence.properties.type === 'SYMBOL') return
    const parentId = sources.get(occurrence.sourceId)
    if (!parentId) throw new Error(`Missing source container ${occurrence.sourceId}`)
    const ordered: string[] = []
    for (const child of occurrence.children) {
      if (MOTION_RECORD_TYPES.has(child.properties.type ?? '')) continue
      if (edited) reconcileOccurrenceStructure(child, graph, components)
      if (child.mainComponentId !== null && !sources.has(child.sourceId)) {
        onProgress?.()
        const materialized = materializeInstance(graph, parentId, child, componentIds, {
          blobs,
          motion,
          parentRecord: gridShellRecords.get(occurrence.sourceId),
          sourceChildren: mapInstanceSourceChildren(child, components),
          recordId
        })
        rememberRecords(materialized.nodes)
        keepSlotContentRecords(child, materialized.nodes)
        if (edited) {
          reconcileLiveComponentEdits(graph, materialized)
          if (materialized.root.componentId) resync.add(materialized.root.id)
        }
        sources.set(child.sourceId, materialized.root.id)
      } else if (child.mainComponentId === null && child.properties.type !== 'SYMBOL')
        populateInstances(child)
      const id = sources.get(child.sourceId)
      if (!id) throw new Error(`Missing assembled child ${child.sourceId}`)
      // A layer moved live to another parent stays there; this only orders what the parent holds.
      if (graph.getNode(id)?.parentId === parentId) ordered.push(id)
    }
    const parent = graph.getNode(parentId)
    if (parent) parent.childIds = mergeSavedOrder(graph, parent.childIds, ordered, layers)
  }
  for (const page of pages) populateInstances(page)
  // Before instances sync, so they bind and assign the set properties their variants' copies
  // stand for.
  const componentSources = new Map([...componentIds].map(([source, node]) => [node, source]))
  foldVariantPropertyCopies(graph, layers.created(), (variant) =>
    state.propertyCopies(componentSources.get(variant.id) ?? variant.id)
  )
  for (const instanceId of resync) graph.syncInstance(instanceId)
  if (resync.size > 0) restoreDerivedSizes(graph, derivedSizes)
  // Records name other layers by GUID, so links wait until every layer of the pass exists,
  // instances and the layers inside them included.
  const layerOf = (sourceId: string) => sources.get(sourceId)
  links.link(graph, layerOf)
  for (const record of slides) linkSlideAnimations(graph, record, layerOf)
  // Layers and ranges name their styles by the styles' own IDs, which the records' GUIDs are,
  // so only links to other layers are renamed to the layers this page added.
  for (const node of layers.created()) {
    if (node.styleRuns.length === 0) continue
    node.styleRuns = remapStyleRunReferences(node.styleRuns, {
      variable: (id) => id,
      style: (id) => id,
      node: (id) => sources.get(id) ?? id
    })
  }
  // These passes apply to the nodes this page added, not to the whole graph.
  const materialized = layers.created()
  state.definitionTypes ??= seedDefinitionTypes(graph)
  linkComponentPropertyValues(graph, sources, materialized, state.definitionTypes)
  // Once assignments are linked, nested copies' slots that show content of their own are told
  // apart from those showing their component's.
  recordOwnedSlots(graph, materialized)
  graph.preserveSourceMetadataDuring(() => {
    resolveVariantPropertyValues(graph, materialized)
    applyDocumentLayoutBindings(
      graph,
      { sizes: savedSizeNodes, placements: savedPlacements },
      materialized,
      layoutScales
    )
    applyDocumentTextStyleBindings(graph, materialized)
    applyDocumentPaintBindings(graph, materialized)
    applyDocumentEffectBindings(graph, materialized)
    applyDocumentValueBindings(graph, materialized)
    restoreBakedShaderEffects(graph, materialized)
  })
  // Overrides are recorded while the copies are built; the values they hold are what the layers
  // show once the passes above resolve their styles and bindings.
  for (const node of materialized)
    if (node.type === 'INSTANCE' && !isInstanceLayerId(node.id))
      takeOverrideValuesFromLayers(graph, node)
  return state
}
