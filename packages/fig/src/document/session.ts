import { uniq } from 'es-toolkit'

import type { SceneGraph } from '@open-pencil/scene-graph'

import type { MaterializedComponentOccurrence } from '../instance-overrides/source-children'
import { idOf, parentIdOf } from '../instance-overrides/source-index'
import { figArchiveRecordInfo, type FigArchiveRecordInfo } from '../record-patch'
import {
  checkpointComponent,
  restoreComponentCheckpoint,
  type ComponentCheckpoint
} from './component/checkpoint'
import { createSavedVariants, type SavedVariant } from './component/set-variants'
import type { SceneDependencyClosure } from './dependency-closure'
import { keepContainerOrder, loadPageTransaction } from './load-transaction'
import {
  isComponentBuilt,
  materializeReader,
  withArchiveMedia,
  type AssemblyState,
  type DocumentAssemblyOptions
} from './materialize'
import { createArchiveDocumentReader, type createDocumentReader } from './read'

export interface FigSessionCheckpoint {
  /** Continuation of the import's counter ids, including ids consumed then deleted. */
  nextImportedId?: number
  sources: Array<[string, string]>
  componentIds: Array<[string, string]>
  savedSizeNodeIds: string[]
  loadedPageIds: string[]
  components: Array<[string, ComponentCheckpoint]>
  /** Saved variants, by the set's layer, of the sets with variants no load has built. */
  savedVariants?: Array<[string, SavedVariant[]]>
  /**
   * Instances left out of their definitions because their component would contain itself. They
   * never became layers, and a save drops their records, as Figma's repair deletes them.
   */
  droppedRecordIds?: string[]
}

/**
 * The layers inside a component down to the instances it nests, whose contents are no records,
 * by the record each was built for.
 */
function* componentRecordLayers(component: ComponentCheckpoint): Generator<[string, string]> {
  const instances: string[][] = []
  for (const entry of component.nodes) {
    const sourceId = entry.path.at(-1)
    if (!sourceId) continue
    const inInstance = instances.some(
      (prefix) =>
        prefix.length < entry.path.length && prefix.every((id, index) => entry.path[index] === id)
    )
    if (inInstance) continue
    yield [sourceId, entry.nodeId]
    if (entry.mainComponentId !== null) instances.push(entry.path)
  }
}

/**
 * The layer each archive record became, by record GUID: layers, pages, instances, and the
 * layers inside components down to the instances they nest. A record stays with the layer the
 * reader gave it, as a layer the user moved out of a component keeps its record when the
 * component is built again (`figCheckpointNewLayers`).
 */
export function figCheckpointRecords(checkpoint: FigSessionCheckpoint): Map<string, string> {
  const records = new Map(checkpoint.sources)
  for (const [componentId, component] of checkpoint.components) {
    records.set(componentId, component.rootId)
    for (const [sourceId, nodeId] of componentRecordLayers(component))
      if (!records.has(sourceId)) records.set(sourceId, nodeId)
  }
  return records
}

/**
 * Layers a component build made for records other layers keep, such as the place of a layer the
 * user moved out of a component built again: new layers, which no archive record is.
 */
export function figCheckpointNewLayers(checkpoint: FigSessionCheckpoint): string[] {
  const sources = new Map(checkpoint.sources)
  return checkpoint.components.flatMap(([, component]) =>
    [...componentRecordLayers(component)].flatMap(([sourceId, nodeId]) => {
      const holder = sources.get(sourceId)
      return holder !== undefined && holder !== nodeId ? [nodeId] : []
    })
  )
}

export interface FigSessionResume {
  graph: SceneGraph
  checkpoint: FigSessionCheckpoint
}

function restoreAssemblyState(
  resume: FigSessionResume,
  reader: ReturnType<typeof createDocumentReader>,
  options: DocumentAssemblyOptions
): AssemblyState {
  const { graph, checkpoint } = resume
  const components = new Map<string, MaterializedComponentOccurrence>()
  for (const [id, entry] of checkpoint.components) {
    // A main component deleted since the checkpoint has no layers left to restore. A page whose
    // instances still use it builds it again on the internal page, as a live session does.
    if (!graph.getNode(entry.rootId)) continue
    components.set(id, restoreComponentCheckpoint(graph, reader.readComponent(id, options), entry))
  }
  return {
    graph,
    nextImportedId: checkpoint.nextImportedId ?? inferNextImportedId(graph),
    recordIds: reader.recordIds,
    components,
    sources: new Map(checkpoint.sources),
    componentIds: new Map(checkpoint.componentIds),
    savedSizeNodes: new Set(checkpoint.savedSizeNodeIds),
    propertyCopies: (sourceId) => reader.propertyCopies(sourceId),
    keyframeTrack: (trackId) => reader.keyframeTrack(trackId),
    motionPreset: (instanceId) => reader.motionPreset(instanceId)
  }
}

/** The graph's images and videos are views of `bytes`, which nothing may write to afterwards. */
export function createFigDocumentSession(
  bytes: ArrayBuffer,
  options: DocumentAssemblyOptions = {},
  resume?: FigSessionResume
) {
  const archive = createArchiveDocumentReader(bytes, new Set())
  const sessionOptions = withArchiveMedia(options, archive)
  const state: AssemblyState = resume
    ? restoreAssemblyState(resume, archive.reader, sessionOptions)
    : materializeReader(archive.reader, archive.blobs, sessionOptions)
  state.graph.figKiwiVersion = archive.figKiwiVersion
  // A resumed session runs on the open graph, whose kind may have changed since it was read.
  if (!resume) state.graph.documentKind = archive.kind
  state.graph.figSchemaDeflated = archive.figSchemaDeflated
  const loaded = new Set<string>(resume?.checkpoint.loadedPageIds)
  const edits = watchGraphEdits(state.graph, resume !== undefined)
  let recordInfo: FigArchiveRecordInfo | undefined
  const isDeleted = (layerId: string | undefined): boolean =>
    layerId !== undefined && !state.graph.getNode(layerId)
  const savedVariants = createSavedVariants({
    sets: () => archive.reader.componentSetVariants,
    layerOf: () => state.sources,
    isBuilt: (id) => isComponentBuilt(state, id) || isDeleted(state.sources.get(id)),
    header: (id) => archive.reader.recordHeader(id)
  })
  /** The page a record sits on in the file. */
  const savedPageOf = (sourceId: string): string | undefined => {
    const seen = new Set<string>()
    for (let id: string | undefined = sourceId; id !== undefined && !seen.has(id);) {
      seen.add(id)
      const header = archive.reader.recordHeader(id)
      if (header?.type === 'CANVAS') return id
      id = header && parentIdOf(header)
    }
    return undefined
  }
  /**
   * Whether a record's layer was deleted from a page no load has read, where building the record
   * would put it back. One deleted from a loaded page stays deleted there: a main component
   * instances still use is built on the internal page instead (`materializeReader`).
   */
  const deletedFromUnloadedPage = (sourceId: string, layerId: string | undefined): boolean =>
    isDeleted(layerId) && !loaded.has(savedPageOf(sourceId) ?? '')
  let slotContentIds: ReadonlySet<string> | undefined
  /** Whether a record is slot content, whose layer is in the instance showing it. */
  const isSlotContent = (id: string): boolean => {
    slotContentIds ??= new Set(archive.reader.slotContent.flatMap((record) => idOf(record) ?? []))
    return slotContentIds.has(id)
  }
  /**
   * A layer the user deleted stays deleted: nothing that nests one of its components, or that
   * would sit inside it, is built from the file while that would put it back. Slot content
   * is replaced in its instance by a variant switch or an edit of the slot, and building its
   * record on the internal canvas puts nothing back there.
   */
  const needsDeletedLayer = ({ contentIds, ancestorIds }: SceneDependencyClosure): boolean =>
    [...contentIds].some((id) => deletedFromUnloadedPage(id, state.componentIds.get(id))) ||
    [...ancestorIds].some(
      (id) => deletedFromUnloadedPage(id, state.sources.get(id)) && !isSlotContent(id)
    )
  /**
   * All or none: the components' joint dependencies are checked before any of them is built, and
   * the load is undone when `accept`, run once they are built, throws.
   */
  const loadComponents = (
    ids: readonly string[],
    accept: () => void = () => undefined,
    onProgress?: () => void
  ): boolean => {
    const pending = ids.filter((id) => !isComponentBuilt(state, id))
    if (pending.length === 0) {
      return true
    }
    const reader = archive.reader.selectComponents(pending)
    if (needsDeletedLayer(reader.dependencyClosure)) {
      return false
    }
    loadPageTransaction(state, reader.dependencyClosure, () => {
      keepContainerOrder(state, reader, reader.dependencyClosure.ancestorIds, () =>
        materializeReader(reader, archive.blobs, sessionOptions, state, {
          edited: edits.edited,
          onProgress,
          loadedPageIds: loaded
        })
      )
      accept()
    })
    return true
  }
  return {
    checkpoint(): FigSessionCheckpoint {
      return structuredClone({
        nextImportedId: state.nextImportedId,
        sources: [...state.sources],
        componentIds: [...state.componentIds],
        savedSizeNodeIds: [...state.savedSizeNodes],
        loadedPageIds: [...loaded],
        components: [...state.components].map(([id, component]) => [
          id,
          checkpointComponent(component)
        ]),
        savedVariants: savedVariants.bySetLayer(),
        droppedRecordIds: uniq([
          ...(resume?.checkpoint.droppedRecordIds ?? []),
          ...archive.reader.droppedRecords()
        ])
      } satisfies FigSessionCheckpoint)
    },
    /** The saved variants of the set a layer is, when a load has left some of them unbuilt. */
    savedVariants(setLayerId: string): readonly SavedVariant[] {
      return savedVariants.ofSetLayer(setLayerId)
    },
    layerOf(sourceId: string): string | undefined {
      return state.sources.get(sourceId)
    },
    /**
     * Build components the pages left out, such as variants no instance uses, with what they
     * depend on. Layers already in the graph keep their order; the new ones take their saved
     * places among them. Returns whether they are built: none is when one of them needs a layer
     * the user deleted.
     */
    loadComponents,
    graph: state.graph,
    graphPageId(sourcePageId: string): string | undefined {
      return archive.reader.pages.some((page) => page.id === sourcePageId)
        ? state.sources.get(sourcePageId)
        : undefined
    },
    pages: archive.reader.pages,
    /** Where a patch of this archive starts its new GUIDs and blob indices. */
    archiveRecordInfo(): FigArchiveRecordInfo {
      recordInfo ??= figArchiveRecordInfo({
        records: archive.records,
        resources: archive.reader.resources,
        slotContent: archive.reader.slotContent,
        blobs: archive.blobs,
        imageHashes: archive.images.map(([hash]) => hash),
        componentNeeds: archive.componentNeeds
      })
      return recordInfo
    },
    /** `onProgress` is called as the load advances, so a caller can tell a slow load from a stuck one. */
    loadPage(id: string, onProgress?: () => void): void {
      if (loaded.has(id)) return
      const reader = archive.reader.selectPages(new Set([id]))
      const { contentIds, ancestorIds } = reader.dependencyClosure
      // On the internal canvas a switch may have built variants of a set before its page loads.
      const internalOnly = archive.reader.pages.find((page) => page.id === id)?.internalOnly
      if (internalOnly && needsDeletedLayer(reader.dependencyClosure)) {
        throw new Error(`Page ${id} nests a component that was deleted after the file opened`)
      }
      const keptContainers = internalOnly ? [...contentIds, ...ancestorIds] : []
      loadPageTransaction(state, reader.dependencyClosure, () =>
        keepContainerOrder(state, reader, keptContainers, () => {
          materializeReader(reader, archive.blobs, sessionOptions, state, {
            edited: edits.edited,
            onProgress,
            loadedPageIds: loaded
          })
          loaded.add(id)
        })
      )
    },
    get loadedPageIds(): ReadonlySet<string> {
      return new Set(loaded)
    }
  }
}

/**
 * Whether the graph may hold edits made since the file loaded, which a page load has to
 * reconcile its new instances with. A resumed session's graph may; a fresh one's does once a
 * layer changes outside page loads and derived layout, the edits the archive tracker counts.
 */
function watchGraphEdits(graph: SceneGraph, resumed: boolean): { readonly edited: boolean } {
  let edited = resumed
  if (edited) return { edited }
  const isEdit = () => !graph.isApplyingImportedState && !graph.isApplyingDerivedLayout
  const markEdited = () => {
    if (!isEdit()) return
    edited = true
    stop()
  }
  const stop = graph.observeNodeChanges({ before: markEdited, created: markEdited })
  return {
    get edited() {
      return edited
    }
  }
}

/** Compatibility with checkpoints saved before they carried the import counter. */
function inferNextImportedId(graph: SceneGraph): number {
  let next = 3
  const ids = [
    ...graph.nodes.keys(),
    ...graph.variables.keys(),
    ...graph.variableCollections.keys(),
    ...[...graph.variableCollections.values()].flatMap((collection) =>
      collection.modes.map((mode) => mode.modeId)
    )
  ]
  for (const id of ids) {
    if (!/^0:\d+$/.test(id)) continue
    next = Math.max(next, Number(id.slice(2)) + 1)
  }
  return next
}
