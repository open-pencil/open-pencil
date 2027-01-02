import type { SceneGraph, SceneNode } from '@open-pencil/scene-graph'
import { instanceMainComponent, keepUsedMainComponents } from '@open-pencil/scene-graph/instances'
import type { Color } from '@open-pencil/scene-graph/primitives'

import {
  getPageColor,
  setDefaultPageBackground,
  setPageBackgrounds
} from '#core/figma-api/page-backgrounds'
import {
  canUseFigPopulationWorker,
  createFigPopulationWorker
} from '#core/kiwi/fig/population/client'
import {
  isReaderLayerPending,
  isReaderPagePending,
  pendingReaderPageOfNode,
  recoverReaderPage
} from '#core/kiwi/fig/session/document-state'
import { computeAllLayouts } from '#core/layout'
import { prepareGraphFonts } from '#core/text/prepare'

import { recordEdit } from './history/edit'
import * as folders from './pages/folders'
import { createPageLayouts } from './pages/layouts'
import { createPageViewportStore } from './pages/viewports'
import type { EditorContext } from './types'

export interface PageSwitchProgress {
  phase:
    | 'populating-page'
    | 'resolving-fonts'
    | 'resolving-fallbacks'
    | 'layout'
    | 'drawing-shaders'
  detail?: string
  completed?: number
  total?: number
}

export interface PreparePageOptions {
  onProgress?: (progress: PageSwitchProgress) => void
  signal?: AbortSignal
}

export interface PreparedPage {
  pageId: string
  generation: number
}

export type SwitchPageOptions = PreparePageOptions

function throwIfAborted(signal?: AbortSignal): void {
  signal?.throwIfAborted()
}

const MAX_CONCURRENT_FONT_LOADS = 4
/** What preparing a page needs drawn once it is laid out, such as its shaders' frames. */
interface PageDrawing {
  drawPageShaderFrames(
    pageId: string,
    options: { signal?: AbortSignal; onProgress?: (progress: PageSwitchProgress) => void }
  ): Promise<void>
}

/**
 * The component sets on other pages that instances on `pageId` show a variant of, nested
 * instances included, and the sets those sets' variants use in turn. Reading a page brings in
 * each such set whole, so its variants can be switched to; they get fonts and layout here
 * rather than their pages, whose other layers the page does not use.
 */
export function componentSetsUsed(graph: SceneGraph, pageId: string): string[] {
  const sets = new Set<string>()
  const pending = [pageId]
  const visit = (id: string): void => {
    for (const node of graph.getChildren(id)) {
      if (node.type === 'INSTANCE') {
        const component = instanceMainComponent(graph, node)
        const set = component?.parentId ? graph.getNode(component.parentId) : undefined
        if (set?.type === 'COMPONENT_SET' && graph.pageOf(set.id) !== pageId && !sets.has(set.id)) {
          sets.add(set.id)
          pending.push(set.id)
        }
      }
      visit(node.id)
    }
  }
  for (let id = pending.pop(); id !== undefined; id = pending.pop()) visit(id)
  return [...sets]
}

/** `deleteRefusal` is why `deletePage` would be refused now, checked again after its page loads. */
export function createPageActions(
  ctx: EditorContext,
  drawing: PageDrawing,
  deleteRefusal: () => Error | null
) {
  const pageViewportStore = createPageViewportStore(ctx)
  const pageLayouts = createPageLayouts(ctx)
  function syncPageColor() {
    ctx.state.pageColor = getPageColor(ctx.graph.getNode(ctx.state.currentPageId))
  }
  syncPageColor()
  ctx.onEditorEvent('graph:replaced', syncPageColor)
  ctx.onEditorEvent('node:updated', (id, changes) => {
    if (id === ctx.state.currentPageId && changes.source) syncPageColor()
  })
  // Undo or redo can take away the page on screen, as one that brings back pages an edit replaced
  // does: the page the edit was made from opens, where it exists, else the first page.
  ctx.onEditorEvent('history:changed', (change, step) => {
    if (change !== 'undo' && change !== 'redo') return
    if (ctx.graph.getNode(ctx.state.currentPageId)) return
    const madeFrom = step?.changes.flatMap((item) =>
      item.kind === 'document' ? [item.change.pageId] : []
    )
    const target =
      madeFrom?.find((pageId) => ctx.graph.getNode(pageId)?.type === 'CANVAS') ??
      ctx.graph.getPages().at(0)?.id
    if (target) void switchPage(target)
  })
  let populationWorkerInstance: ReturnType<typeof createFigPopulationWorker> | undefined
  let populationWorkerGeneration = 0
  let pageSwitchGeneration = 0
  // Off-screen preparations per document, shared by concurrent callers and kept once they
  // succeed. Later edits lay out their own scope, as they do on the page on screen.
  const offscreenPreparations = new WeakMap<SceneGraph, Map<string, Promise<boolean>>>()

  function populationWorker() {
    if (!canUseFigPopulationWorker(ctx.graph)) return null
    populationWorkerInstance ??= createFigPopulationWorker(ctx.graph)
    return populationWorkerInstance
  }

  /** `switchGeneration` is null for a lookup, which no page switch can supersede. */
  async function populatePage(
    pageId: string,
    switchGeneration: number | null,
    signal?: AbortSignal
  ): Promise<boolean | null> {
    throwIfAborted(signal)
    // A page the reader has loaded, or one made here, has nothing to load.
    if (!isReaderPagePending(ctx.graph, pageId)) return false
    ctx.emitEditorEvent('page:loading', pageId)
    // A load the caller stops waiting for goes on in the worker, whose layers still apply here;
    // the page has loaded once they all have.
    const load = { ended: false, workerLoading: false, abandoned: false }
    const end = () => {
      if (load.ended) return
      load.ended = true
      ctx.emitEditorEvent('page:loaded', pageId)
    }
    try {
      return await loadFromFile(pageId, switchGeneration, signal, load, end)
    } finally {
      load.abandoned = true
      if (!load.workerLoading) end()
    }
  }

  async function loadFromFile(
    pageId: string,
    switchGeneration: number | null,
    signal: AbortSignal | undefined,
    load: { workerLoading: boolean; abandoned: boolean },
    end: () => void
  ): Promise<boolean | null> {
    const worker = populationWorker()
    const workerGeneration = populationWorkerGeneration
    if (worker) load.workerLoading = true
    const workerResult = worker
      ? await worker.populate(pageId, signal, () => {
          load.workerLoading = false
          if (load.abandoned) end()
        })
      : null
    throwIfAborted(signal)
    if (
      workerGeneration !== populationWorkerGeneration ||
      (switchGeneration !== null && switchGeneration !== pageSwitchGeneration)
    ) {
      return null
    }
    if (workerResult === null) {
      worker?.terminate()
      populationWorkerInstance = undefined
    }
    // Deleted while it loaded: it stays unread, so it loads again if undo brings it back.
    if (!ctx.graph.getNode(pageId)) return null
    return (
      workerResult ??
      (isReaderPagePending(ctx.graph, pageId) && recoverReaderPage(ctx.graph, pageId))
    )
  }

  /** Loads the fonts the layers under `rootIds` use, with fallbacks for their scripts. */
  async function resolveFonts(
    rootIds: readonly string[],
    pageName: string,
    options: PreparePageOptions
  ): Promise<void> {
    const childIds = rootIds.flatMap((id) => ctx.graph.getChildren(id).map((node) => node.id))
    try {
      await prepareGraphFonts(ctx.graph, childIds, {
        loadFont: ctx.loadFont,
        hide: true,
        signal: options.signal,
        concurrency: MAX_CONCURRENT_FONT_LOADS,
        label: pageName,
        onProgress: options.onProgress
      })
    } finally {
      ctx.getRenderer()?.invalidateAllPictures()
    }
  }

  async function preparePage(
    pageId: string,
    options: PreparePageOptions = {}
  ): Promise<PreparedPage | null> {
    const page = ctx.graph.getNode(pageId)
    if (page?.type !== 'CANVAS') return null
    const generation = ++pageSwitchGeneration
    throwIfAborted(options.signal)

    options.onProgress?.({ phase: 'populating-page', detail: page.name })
    const populated = await populatePage(pageId, generation, options.signal)
    if (populated === null || generation !== pageSwitchGeneration) return null
    // Switching a variant, in the panel or in preview, needs the rest of its set laid out with
    // its fonts. Reading the page brought each set it uses in whole; those on other pages are
    // laid out here, without the rest of their pages.
    const sets = componentSetsUsed(ctx.graph, pageId)
    await resolveFonts([pageId, ...sets], page.name, options)
    throwIfAborted(options.signal)
    if (generation !== pageSwitchGeneration) return null
    if (sets.length > 0)
      ctx.graph.applyDerivedLayoutDuring(() => {
        for (const setId of sets) computeAllLayouts(ctx.graph, setId)
      })
    // A page visited before keeps the layout it got then, unless something it depends on changed.
    if ((ctx.getRenderer() || populated) && !pageLayouts.isCurrent(pageId)) {
      options.onProgress?.({ phase: 'layout', detail: page.name })
      ctx.graph.applyDerivedLayoutDuring(() => computeAllLayouts(ctx.graph, pageId))
      pageLayouts.record(pageId)
    }
    throwIfAborted(options.signal)
    if (generation !== pageSwitchGeneration) return null
    // Frames are drawn at the size layout gives each layer.
    await drawing.drawPageShaderFrames(pageId, options)
    throwIfAborted(options.signal)
    return generation === pageSwitchGeneration ? { pageId, generation } : null
  }

  function commitPageSwitch(prepared: PreparedPage): boolean {
    if (prepared.generation !== pageSwitchGeneration) return false
    const page = ctx.graph.getNode(prepared.pageId)
    if (page?.type !== 'CANVAS') return false

    pageViewportStore.saveCurrentPageViewport()
    const previousPageId = ctx.state.currentPageId
    ctx.state.currentPageId = prepared.pageId
    ctx.state.enteredContainerId = null
    ctx.setSelectedIds(new Set())
    pageViewportStore.restorePageViewport(prepared.pageId)
    if (previousPageId !== prepared.pageId) {
      ctx.emitEditorEvent('page:changed', prepared.pageId, previousPageId)
    }
    ctx.emitEditorEvent('page:shown', prepared.pageId)
    ctx.requestRender()
    return true
  }

  /**
   * Loads a page's layers so they can be searched, without fonts, layout, or switching to
   * it — and without superseding a page switch the user has in progress.
   */
  async function loadPageNodes(pageId: string): Promise<void> {
    if (ctx.graph.getNode(pageId)?.type === 'CANVAS') await populatePage(pageId, null)
  }

  /** The page holding a layer not in the document yet because its page has not loaded. */
  function pageHoldingNode(nodeId: string): Promise<string | null> {
    return ctx.graph.getNode(nodeId)
      ? Promise.resolve(null)
      : pendingReaderPageOfNode(ctx.graph, nodeId)
  }

  async function prepareOffscreenPage(graph: SceneGraph, page: SceneNode): Promise<boolean> {
    const populated = await populatePage(page.id, null)
    if (populated === null || graph !== ctx.graph) return false
    await resolveFonts([page.id], page.name, {})
    if (graph !== ctx.graph) return false
    graph.applyDerivedLayoutDuring(() => computeAllLayouts(graph, page.id))
    return true
  }

  /**
   * Loads a page's layers with their fonts and layout, ready to render, without switching to
   * it or superseding a page switch in progress. False when the document was closed or
   * replaced first. The page on screen already was prepared, when it was shown.
   */
  function preparePageNodes(pageId: string): Promise<boolean> {
    const graph = ctx.graph
    const page = graph.getNode(pageId)
    if (page?.type !== 'CANVAS') return Promise.resolve(false)
    if (pageId === ctx.state.currentPageId) return Promise.resolve(true)
    let preparations = offscreenPreparations.get(graph)
    if (!preparations) {
      preparations = new Map()
      offscreenPreparations.set(graph, preparations)
    }
    const pending = preparations.get(pageId)
    if (pending) return pending
    // A failed or superseded preparation is retried by the next caller.
    const forget = () => preparations.delete(pageId)
    const preparation = prepareOffscreenPage(graph, page).then(
      (ready) => {
        if (!ready) forget()
        return ready
      },
      (error: unknown) => {
        forget()
        throw error
      }
    )
    preparations.set(pageId, preparation)
    return preparation
  }

  /**
   * Lays out the page on screen again when what sized its text has changed since, as for a page
   * shown before any canvas could measure text, which preparing it leaves to the canvas.
   */
  function layOutStaleCurrentPage(): void {
    const pageId = ctx.state.currentPageId
    if (ctx.graph.getNode(pageId)?.type !== 'CANVAS' || pageLayouts.isCurrent(pageId)) return
    ctx.graph.applyDerivedLayoutDuring(() => computeAllLayouts(ctx.graph, pageId))
    pageLayouts.record(pageId)
    ctx.requestRender()
  }

  async function switchPage(pageId: string, options: SwitchPageOptions = {}): Promise<void> {
    const prepared = await preparePage(pageId, options)
    if (prepared) commitPageSwitch(prepared)
  }

  /** Opens the page before or after the current one in the pages panel, stopping at the ends. */
  async function switchToAdjacentPage(step: 1 | -1): Promise<void> {
    const pages = ctx.graph.getPages()
    const index = pages.findIndex((page) => page.id === ctx.state.currentPageId)
    const next = index + step
    if (index === -1 || next < 0 || next >= pages.length) return
    await switchPage(pages[next].id)
  }

  function clearPageViewports() {
    populationWorkerGeneration++
    pageSwitchGeneration++
    populationWorkerInstance?.terminate()
    populationWorkerInstance = undefined
    pageViewportStore.clearPageViewports()
  }

  function editPages<T>(label: string, change: () => T): T {
    return recordEdit(ctx, { label, selection: 'keep' }, change)
  }

  function addPage(name?: string, parentId?: string) {
    const pages = ctx.graph.getPages()
    const pageName = name ?? `Page ${pages.length + 1}`
    const page = editPages('Add page', () => {
      const created = ctx.graph.addPage(pageName)
      setDefaultPageBackground(ctx.graph, created, ctx.state.theme)
      if (parentId) folders.movePageItem(ctx.graph, created.id, parentId)
      return created
    })
    void switchPage(page.id)
    return page.id
  }

  /** Waits only for a page whose layers its file has not loaded yet: the undo step holds them. */
  async function deletePage(pageId: string): Promise<void> {
    const graph = ctx.graph
    const page = graph.getNode(pageId)
    const pending = isReaderPagePending(graph, pageId)
    if (pending) {
      await loadPageNodes(pageId)
      // While it loads the document can be replaced, or the page deleted and even brought back.
      if (graph !== ctx.graph || graph.getNode(pageId) !== page) return
      // The editor's guard only checked the call as it started.
      const refused = deleteRefusal()
      if (refused) throw refused
    }
    const pages = graph.getPages()
    const idx = pages.findIndex((p) => p.id === pageId)
    if (idx === -1 || pages.length <= 1) return
    recordEdit(ctx, { label: 'Delete page', selection: 'keep', ownStep: pending }, () => {
      // A main component that instances on other pages use moves to the internal page.
      keepUsedMainComponents(ctx.graph, [pageId])
      ctx.graph.deleteNode(pageId)
      folders.forgetDeletedPages(ctx.graph)
    })
    pageViewportStore.deletePageViewport(pageId)
    if (ctx.state.currentPageId === pageId) {
      const newIdx = Math.min(idx, pages.length - 2)
      const remaining = ctx.graph.getPages()
      void switchPage(remaining[newIdx].id)
    }
  }

  function movePage(pageId: string, index: number) {
    const pages = ctx.graph.getPages()
    const currentIndex = pages.findIndex((page) => page.id === pageId)
    if (currentIndex === -1) return

    const nextIndex = Math.max(0, Math.min(index, pages.length - 1))
    if (nextIndex === currentIndex) return

    const target = folders.getPageTree(ctx.graph).find((item) => item.id === pages[nextIndex].id)
    if (!target) return
    const source = folders.getPageTree(ctx.graph).find((item) => item.id === pageId)
    const after = source?.parentId !== target.parentId && currentIndex < nextIndex
    editPages('Move page', () =>
      folders.movePageItem(ctx.graph, pageId, target.parentId, target.index + Number(after))
    )
  }

  function renamePage(pageId: string, name: string) {
    editPages('Rename page', () => ctx.graph.updateNode(pageId, { name }))
  }

  function setPageColor(color: Color) {
    const page = ctx.graph.getNode(ctx.state.currentPageId)
    if (!page) return
    setPageBackgrounds(ctx.graph, page, [
      { type: 'SOLID', color: { ...color }, opacity: 1, visible: true, blendMode: 'NORMAL' }
    ])
    syncPageColor()
    ctx.requestRender()
  }

  /** Advances whenever a page switch starts, so a caller can tell it was overtaken. */
  function pageSwitchCount(): number {
    return pageSwitchGeneration
  }

  /** Whether a page's layers are still in the file it was opened from, not loaded yet. */
  function isPagePending(pageId: string): boolean {
    return isReaderPagePending(ctx.graph, pageId)
  }

  /**
   * Whether the file the document was opened from holds a layer with this ID that has not loaded
   * yet, which loading its page builds.
   */
  function isLayerPending(nodeId: string): boolean {
    return isReaderLayerPending(ctx.graph, nodeId)
  }

  return {
    isPagePending,
    isLayerPending,
    loadPageNodes,
    pageHoldingNode,
    preparePageNodes,
    pageSwitchCount,
    preparePage,
    commitPageSwitch,
    switchPage,
    layOutStaleCurrentPage,
    switchToNextPage: () => switchToAdjacentPage(1),
    switchToPreviousPage: () => switchToAdjacentPage(-1),
    addPage,
    getPageTree: () => folders.getPageTree(ctx.graph),
    addPageInFolder: (parentId: string) => addPage(undefined, parentId),
    createPageFolder: (
      name: string,
      parentId?: string | null,
      index?: number,
      pageIds?: string[]
    ) =>
      editPages('Create page folder', () =>
        folders.createPageFolder(ctx.graph, name, parentId, index, pageIds)
      ),
    renamePageFolder: (id: string, name: string) =>
      editPages('Rename page folder', () => folders.renamePageFolder(ctx.graph, id, name)),
    removePageFolder: (id: string) =>
      editPages('Remove page folder', () => folders.removePageFolder(ctx.graph, id)),
    movePageItem: (id: string, parentId: string | null, index?: number) =>
      editPages('Move page or folder', () => folders.movePageItem(ctx.graph, id, parentId, index)),
    deletePage,
    movePage,
    renamePage,
    setPageColor,
    clearPageViewports
  }
}
