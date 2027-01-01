import {
  createFigDocumentSession,
  figCheckpointRecords,
  neededByUnloadedPages,
  type FigArchiveRecordInfo,
  type FigSessionCheckpoint,
  type SavedVariant
} from '@open-pencil/fig'
import type { SceneGraph } from '@open-pencil/scene-graph'
import { compareCodeUnits } from '@open-pencil/std/strings'

import { figArchive } from '#core/kiwi/fig/session/archive/access'
import { readerSessionOptions, type FigReaderDiagnostic } from '#core/kiwi/fig/session/options'

/**
 * Per-graph reader state: the archive bytes, the live session or its checkpoint, and the
 * records that session skipped. Page population, diagnostics and recovery all read it.
 */
interface ReaderState {
  /** The archive, until every page is in the graph and nothing is left to read from it. */
  bytes?: ArrayBuffer
  checkpoint?: FigSessionCheckpoint
  session?: ReturnType<typeof createFigDocumentSession>
  /** Records skipped by sessions this recovery state has opened. */
  diagnostics: FigReaderDiagnostic[]
  /** Every page is loaded and the reader released; only the diagnostics remain. */
  complete?: true
  /** The GUIDs of the archive's records, the IDs their layers take when they load. */
  recordIds: readonly string[]
  /** What loading each page builds, until every page is loaded. */
  componentNeeds?: FigArchiveRecordInfo['componentNeeds']
  /** The components the pages not loaded yet need, until another page loads. */
  neededUnloaded?: { loadedPages: number; ids: ReadonlySet<string> }
  /** `recordIds` in code-unit order, sorted on first lookup. */
  sortedRecordIds?: string[]
}
const states = new WeakMap<SceneGraph, ReaderState>()
/** Stops the population worker loading this graph's pages, while one does. */
const workerStops = new WeakMap<SceneGraph, () => void>()

/**
 * Registers how to stop the population worker loading `graph`'s pages. Both readers would name
 * the layers they build alike, so a reader opened on this thread stops the worker first.
 */
export function registerReaderWorkerStop(graph: SceneGraph, stop: () => void): void {
  workerStops.set(graph, stop)
}

/** Asks the state by its graph: a question holding the state would keep a released archive. */
function registerState(graph: SceneGraph, state: ReaderState): void {
  states.set(graph, state)
  graph.isNeededByUnloadedLayers = (componentId) => {
    const needed = unloadedNeeds(states.get(graph))
    return needed.size > 0 && holdsNeeded(graph, componentId, needed)
  }
}

/**
 * Whether a layer or one inside it is needed, such as a pattern's source, where the layers are
 * now. A component nested in it is kept by itself, so its layers do not count.
 */
function holdsNeeded(graph: SceneGraph, id: string, needed: ReadonlySet<string>): boolean {
  return (
    needed.has(id) ||
    graph
      .getChildren(id)
      .some(
        (child) =>
          child.type !== 'COMPONENT' &&
          child.type !== 'COMPONENT_SET' &&
          holdsNeeded(graph, child.id, needed)
      )
  )
}

/**
 * The components and named layers that loading the document's remaining pages builds, by
 * ID, which is their record's GUID. A load would read one deleted for good back from the file,
 * without what was edited since it opened.
 */
function unloadedNeeds(state: ReaderState | undefined): ReadonlySet<string> {
  if (!state?.componentNeeds) {
    return new Set()
  }
  const { session, checkpoint, componentNeeds } = state
  const loaded = session?.loadedPageIds ?? new Set(checkpoint?.loadedPageIds)
  if (state.neededUnloaded?.loadedPages !== loaded.size) {
    const ids = neededByUnloadedPages(componentNeeds, loaded)
    state.neededUnloaded = { loadedPages: loaded.size, ids }
  }
  return state.neededUnloaded.ids
}

export function registerReaderRecovery(
  graph: SceneGraph,
  bytes: ArrayBuffer,
  checkpoint: FigSessionCheckpoint,
  { recordIds, componentNeeds }: Pick<ReaderState, 'recordIds' | 'componentNeeds'> = {
    recordIds: []
  }
): void {
  registerState(graph, { bytes, checkpoint, diagnostics: [], recordIds, componentNeeds })
}

export function registerReaderSession(
  bytes: ArrayBuffer,
  session: ReturnType<typeof createFigDocumentSession>,
  diagnostics: FigReaderDiagnostic[] = []
): void {
  const { recordIds, componentNeeds } = session.archiveRecordInfo()
  registerState(session.graph, { bytes, session, diagnostics, recordIds, componentNeeds })
}

/** Records skipped while opening, recovering, or exporting this graph's document. */
export function readerDiagnostics(graph: SceneGraph): readonly FigReaderDiagnostic[] {
  return states.get(graph)?.diagnostics ?? []
}

export function isReaderPagePending(graph: SceneGraph, pageId: string): boolean {
  const state = states.get(graph)
  if (!state || state.complete) return false
  const session = state.session
  // A session answers from its pages; its checkpoint copies every record's layer and component.
  if (session) {
    const page = session.pages.find((candidate) => session.graphPageId(candidate.id) === pageId)
    return page !== undefined && !session.loadedPageIds.has(page.id)
  }
  const checkpoint = state.checkpoint
  const sourceId = checkpoint?.sources.find(([, graphId]) => graphId === pageId)?.[0]
  return sourceId !== undefined && !checkpoint?.loadedPageIds.includes(sourceId)
}

/** The records each checkpoint has built, by record GUID, read once per checkpoint. */
const builtRecords = new WeakMap<FigSessionCheckpoint, Map<string, string>>()

function isRecordBuilt(state: ReaderState, sourceId: string): boolean {
  if (state.session) return state.session.layerOf(sourceId) !== undefined
  const checkpoint = state.checkpoint
  if (!checkpoint) return false
  let built = builtRecords.get(checkpoint)
  if (!built) {
    built = figCheckpointRecords(checkpoint)
    builtRecords.set(checkpoint, built)
  }
  return built.has(sourceId)
}

function hasRecord(state: ReaderState, sourceId: string): boolean {
  state.sortedRecordIds ??= state.recordIds.toSorted(compareCodeUnits)
  const sorted = state.sortedRecordIds
  let low = 0
  let high = sorted.length
  while (low < high) {
    const middle = (low + high) >>> 1
    if (compareCodeUnits(sorted[middle], sourceId) < 0) low = middle + 1
    else high = middle
  }
  return sorted[low] === sourceId
}

/**
 * Whether the file holds a layer with this ID that no load has built yet, which loading its page
 * builds: a record's layer takes the record's GUID, and a copy inside an instance the ID its place
 * spells, `I<instance>;<GUID>`, built with that instance. A layer added to a copy of the document
 * takes an ID of a random session of its own, so the file never builds one beside it. Answers
 * from what the reader keeps, loading nothing.
 */
export function isReaderLayerPending(graph: SceneGraph, id: string): boolean {
  const state = states.get(graph)
  if (!state || state.complete || graph.getNode(id)) return false
  const copyEnd = id.startsWith('I') ? id.indexOf(';') : -1
  const sourceId = copyEnd === -1 ? id : id.slice(1, copyEnd)
  return hasRecord(state, sourceId) && !isRecordBuilt(state, sourceId)
}

/**
 * The page holding a layer of the file while that page has not loaded, so a layer named by its
 * ID, as a link to it names it, is found by loading its page. A layer's ID is its record's GUID;
 * the archive answers which page holds it, in the reader's worker when there is one.
 */
export async function pendingReaderPageOfNode(
  graph: SceneGraph,
  nodeId: string
): Promise<string | null> {
  const archive = figArchive(graph)
  const checkpoint = readerCheckpoint(graph)
  if (!archive || !checkpoint || states.get(graph)?.complete) return null
  const [pageGuid] = await archive.recordPages([nodeId])
  const pageId = pageGuid ? figCheckpointRecords(checkpoint).get(pageGuid) : undefined
  return pageId && isReaderPagePending(graph, pageId) ? pageId : null
}

/** Where the reader stands: which records became which layers, and which pages it loaded. */
export function readerCheckpoint(graph: SceneGraph): FigSessionCheckpoint | undefined {
  const state = states.get(graph)
  return state?.session?.checkpoint() ?? state?.checkpoint
}

export function hasReaderSession(graph: SceneGraph): boolean {
  return states.has(graph)
}

export function populateFigPage(graph: SceneGraph, pageId: string): boolean {
  return isReaderPagePending(graph, pageId) ? recoverReaderPage(graph, pageId) : false
}

export function populateAllFigPages(graph: SceneGraph): boolean {
  let changed = false
  for (const page of graph.getPages()) {
    if (populateFigPage(graph, page.id)) changed = true
  }
  return changed
}

/**
 * Drop the session and the archive once every page is in the graph, internal ones included, which
 * the first full save loads. The session keeps every record of the file decoded, which for a
 * large design kit is gigabytes, and no page is pending. The checkpoint stays: it says which
 * record each layer came from, which saving only the changed records still reads.
 */
function releaseLoadedReader(state: ReaderState): void {
  const session = state.session
  if (!session?.pages.every((page) => session.loadedPageIds.has(page.id))) return
  state.checkpoint = session.checkpoint()
  state.session = undefined
  state.bytes = undefined
  state.complete = true
  state.recordIds = []
  state.componentNeeds = undefined
  state.neededUnloaded = undefined
  state.sortedRecordIds = undefined
}

/**
 * Load the pages the editor never shows, such as Figma's internal canvas, into the document's own
 * graph, so a save no longer opens a second session to read them into its copy. Their layers
 * never draw and loading them is not an edit. Only a live session loads them: while a population
 * worker still fills the graph, a second session must not, and the export reads them as before.
 */
export function populateFigInternalPages(graph: SceneGraph): boolean {
  const state = states.get(graph)
  const session = state?.session
  if (!state || !session) return false
  let changed = false
  for (const page of session.pages) {
    if (!page.internalOnly || session.loadedPageIds.has(page.id)) continue
    graph.applyImportedStateDuring(() => session.loadPage(page.id))
    changed = true
  }
  releaseLoadedReader(state)
  return changed
}

/**
 * Whether a save still has pages to read from the archive, which it reads into a copy of the
 * document: a population worker still fills the graph, or a page is not loaded yet.
 */
export function hasPendingReaderPages(graph: SceneGraph): boolean {
  const state = states.get(graph)
  if (!state || state.complete) return false
  const session = state.session
  return !session || !session.pages.every((page) => session.loadedPageIds.has(page.id))
}

/**
 * Load the pages the document has not loaded into `target`, a copy of it, for an export. Returns
 * where that reader stands, which names the record each layer of the copy came from.
 */
export function populateReaderExport(
  source: SceneGraph,
  target: SceneGraph
): FigSessionCheckpoint | undefined {
  const state = states.get(source)
  if (!state || state.complete) return undefined
  const live = state.session
  // Every page is already in the graph the target was copied from.
  if (live?.pages.every((page) => live.loadedPageIds.has(page.id))) return undefined
  const checkpoint = live?.checkpoint() ?? state.checkpoint
  if (!checkpoint || !state.bytes) throw new Error('Missing reader checkpoint')
  const session = createFigDocumentSession(state.bytes, readerSessionOptions(state.diagnostics), {
    graph: target,
    checkpoint
  })
  // Export must include internal content too, not just the dependency closure needed
  // for visible pages. Loading happens on the isolated target, never the live graph.
  for (const page of session.pages) session.loadPage(page.id)
  return session.checkpoint()
}

export function updateReaderRecovery(graph: SceneGraph, checkpoint: FigSessionCheckpoint): void {
  const state = states.get(graph)
  if (state && !state.session) state.checkpoint = checkpoint
}

export function releaseReaderRecovery(graph: SceneGraph): void {
  states.delete(graph)
  workerStops.delete(graph)
}

/**
 * The live session on this thread, opened from the checkpoint. The worker stops loading first:
 * both readers would carry on from that checkpoint and give the layers they build the same IDs.
 */
function liveReaderSession(
  graph: SceneGraph,
  state: ReaderState
): ReturnType<typeof createFigDocumentSession> {
  workerStops.get(graph)?.()
  workerStops.delete(graph)
  if (!state.session) {
    if (!state.checkpoint || !state.bytes) throw new Error('Missing reader checkpoint')
    state.session = createFigDocumentSession(state.bytes, readerSessionOptions(state.diagnostics), {
      graph,
      checkpoint: state.checkpoint
    })
  }
  return state.session
}

export function recoverReaderPage(graph: SceneGraph, pageId: string): boolean {
  const state = states.get(graph)
  if (!state) throw new Error('No reader recovery state')
  if (state.complete) return false
  const session = liveReaderSession(graph, state)
  const page = session.pages.find((page) => session.graphPageId(page.id) === pageId)
  if (!page) throw new Error(`Unknown graph page ${pageId}`)
  const populated = !session.loadedPageIds.has(page.id)
  // The layers come from the opened file, as they do through the population worker's delta.
  graph.applyImportedStateDuring(() => session.loadPage(page.id))
  releaseLoadedReader(state)
  return populated
}

/**
 * Every variant of a component set the file holds, in saved order, when the graph lacks some: a
 * library set copied into the file keeps only the variants its instances use until another is
 * asked for. Empty when every variant is built.
 */
export function savedReaderVariants(graph: SceneGraph, setId: string): readonly SavedVariant[] {
  const state = states.get(graph)
  if (!state || state.complete) {
    return []
  }
  if (state.session) {
    return state.session.savedVariants(setId)
  }
  return state.checkpoint?.savedVariants?.find(([layerId]) => layerId === setId)?.[1] ?? []
}

/**
 * Build variants `savedReaderVariants` names, from the opened file, as a page load would.
 * Returns whether they are built: none is when one of them needs a layer the user deleted. When
 * `accept` throws once they are built, the load is undone and the error rethrown.
 */
export function loadReaderVariants(
  graph: SceneGraph,
  variantIds: readonly string[],
  accept?: () => void
): boolean {
  const state = states.get(graph)
  if (!state || state.complete) {
    return false
  }
  const session = liveReaderSession(graph, state)
  return graph.applyImportedStateDuring(() => session.loadComponents(variantIds, accept))
}

/** `loadReaderVariants` for one variant, returning its layer once built. */
export function loadReaderVariant(graph: SceneGraph, variantId: string): string | undefined {
  // Built from the file, as a page loads, outside any edit open now, such as a script's tool
  // call: undoing that edit would remove the variant while the reader still counts it built.
  if (!graph.runOutsideEdits(() => loadReaderVariants(graph, [variantId]))) {
    return undefined
  }
  return states.get(graph)?.session?.layerOf(variantId)
}
