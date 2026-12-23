import type { Canvas } from '@open-pencil/canvaskit'
import type { SceneGraph } from '@open-pencil/scene-graph'

import { type RenderChunkIndex, RenderChunkPictureCache } from '#core/canvas/renderer/chunks'
import { rendererNow } from '#core/canvas/renderer/clock'
import { navigating } from '#core/canvas/renderer/navigation'
import type { SkiaRenderer } from '#core/canvas/renderer/skia'

import { AwaitingTiles } from './awaiting'
import {
  type InvalidationReason,
  type CachedTile,
  TileImageCache,
  viewportTileBytes,
  viewportTileCacheBudget,
  type TileMemory
} from './cache'
import { ChangePresentation } from './changes'
import { TilePageContent } from './content'
import { TileCostModel } from './cost'
import { emptyFrameResult, frameViewport, type TiledSceneFrameResult } from './frame'
import { exactTileLevel, type TileKey, tileLevel, type TileWorldBounds } from './geometry'
import { LevelPresentation } from './levels'
import { type TilePlan, planTiles, type TilePlanOptions, standInLookup } from './planner'
import { drawPresentation, resolveVisible, type VisiblePresentation } from './presentation'
import { RecordingProgress } from './progress'
import {
  childTileKeys,
  deleteRenderedTile,
  downsampleTile,
  drawTile,
  estimateTileCost,
  isDrawnTile,
  recordTilePictures,
  type RenderedTile,
  tileJobResult,
  type TileRecordingProgress
} from './render'
import { TileScheduler, type TileJob } from './scheduler'
import { awaitsRedraw, type ReadyPageTiles } from './snapshot'
import {
  addBackgroundStages,
  dropBackgroundStages,
  plannedTileLevels,
  tileStageLevels
} from './stages'
import { TileSurfacePool } from './surface-pool'
import { emitTileCoverageComplete, emitTileFrameTrace } from './telemetry'

const TILE_FRAME_BUDGET_MS = 8
/** Tile work per frame while the viewport moves, leaving the rest to input and presentation. */
const NAVIGATION_TILE_BUDGET_MS = 2
/** The one tile a moving frame may still afford past its budget; dearer tiles wait for idle. */
const NAVIGATION_FIRST_TILE_LIMIT_MS = 4
const MAXIMUM_TILE_JOBS_PER_FRAME = 128
const TILE_OVERSCAN = 1
/**
 * How long a zoom must hold its scale before the exact level renders under the moving budget;
 * until then the frame renders the quantized step, as wheel and pinch input leave frames with no
 * scale change between their events.
 */
const ZOOM_PAUSE_MS = 100
/**
 * How long after a content change the background stages wait: an edit in progress, such as
 * typing, invalidates the page copy and the backdrop under it at every keystroke, and a coarse
 * tile over thousands of chunks costs a frame or more to render from the scene, so they are
 * rebuilt once the content has been still for this long.
 */
const BACKGROUND_QUIET_MS = 300

function isVisibleJob(job: TileJob): boolean {
  return job.priority !== 'overscan'
}

export interface TiledSceneControllerOptions {
  /** The clock the scheduler's deadline and the tile cost model share. */
  now?: () => number
  /** The tile cache's byte budget for a viewport whose tiles weigh `viewportBytes`. */
  tileCacheBudget?: (viewportBytes: number, memory: TileMemory) => number
}

export class TiledSceneController {
  /**
   * Visible-level tiles rendered and kept since the controller was made, background stages left
   * out; a test reads it to prove a gesture rebuilt none.
   */
  visibleTilesRendered = 0
  private readonly progress = new RecordingProgress()
  private readonly now: () => number
  /** The dot grid the cached tiles were painted with, which a document kind change replaces. */
  private dotGrid: number | null = null
  /** The page colour under the cached tiles, which a theme or page background change replaces. */
  private pageColor = ''
  private navigationActive = false
  private cancelledJobs = 0
  private lastCoveredGeneration = ''
  private lastLevel: number | null = null
  /** When the visible level last changed, on the controller's clock. */
  private levelChangedAt = Number.NEGATIVE_INFINITY
  private readonly levels = new LevelPresentation()
  /**
   * Set when a frame of background work evicted a tile its own plan needs: the cache cannot hold
   * the plan, so the stages stop rather than render each other out until the view changes.
   */
  private backgroundSaturated = false
  /** The last frame withheld the background stages for the quiet spell: frames must go on. */
  private backgroundWaiting = false
  private readonly tileCacheBudget: (viewportBytes: number, memory: TileMemory) => number
  private memory: TileMemory = {}
  /** The tile bytes of the last frame's viewport, which a change of memory resizes the cache to. */
  private viewportBytes = 0
  private readonly pictureCache = new RenderChunkPictureCache()
  private readonly recordingProgress: TileRecordingProgress = new WeakMap()
  private readonly tileCache = new TileImageCache()
  private readonly surfacePool = new TileSurfacePool()
  readonly awaiting = new AwaitingTiles(this.surfacePool)
  private readonly scheduler: TileScheduler
  private readonly costs = new TileCostModel()
  private readonly content: TilePageContent
  private readonly changes: ChangePresentation

  constructor(options: TiledSceneControllerOptions = {}) {
    this.now = options.now ?? rendererNow
    this.tileCacheBudget = options.tileCacheBudget ?? viewportTileCacheBudget
    this.scheduler = new TileScheduler({
      now: this.now,
      budgetMs: TILE_FRAME_BUDGET_MS,
      maximumJobsPerFrame: MAXIMUM_TILE_JOBS_PER_FRAME
    })
    this.content = new TilePageContent(this.now, this.pictureCache, this.tileCache, this.awaiting)
    this.changes = new ChangePresentation(this.tileCache, this.now)
  }

  invalidateNode(nodeId: string, graph?: SceneGraph, reason?: InvalidationReason): void {
    this.content.invalidateNode(nodeId, graph, reason)
  }

  /**
   * A structural change: `nodeId` was added, removed, moved under another parent, or changed in
   * a way that reshapes its chunks. The page child whose subtree holds it is rebuilt at the next
   * frame, with its pictures and the tiles it touched; the rest of the page keeps its tiles.
   * Without a layer, as when a document loads or is replaced, everything is dropped.
   */
  invalidateStructure(nodeId?: string, parentId?: string | null): void {
    if (nodeId === undefined) {
      this.redrawFromScratch()
      return
    }
    this.content.invalidateStructure(nodeId, parentId)
  }

  /** Grows with each visible tile rendered and each frame that records part of one. */
  get visibleTileProgress(): number {
    return this.progress.count
  }

  /**
   * Whether invalidations recorded since the last frame still await it. Unlike the renderer's
   * settlement flags, this is current between frames; queued background jobs do not count, as
   * settlement means the visible tiles.
   */
  hasPendingWork(): boolean {
    return this.content.hasPendingWork()
  }

  /**
   * Tells the cache what the host knows of the memory its tiles share. A hidden canvas draws no
   * frames, so the budget changes at once rather than at the next frame.
   */
  setMemory(memory: TileMemory): void {
    this.memory = memory
    if (this.viewportBytes > 0) {
      this.tileCache.setBudget(this.tileCacheBudget(this.viewportBytes, memory))
    }
  }

  /** The tile cache's current byte budget. */
  tileCacheBytes(): number {
    return this.tileCache.budget()
  }

  /**
   * Renders due tiles within the frame's budget and presents the viewport from the cache: exact
   * tiles where they exist, the nearest level's tiles scaled where they do not, and the page
   * colour where no level has one, until its tile renders. Nothing is drawn straight from the
   * scene, whose whole-page picture a large document cannot afford. Navigation keeps presenting
   * and renders under a shorter budget: the exact level while panning or paused, and while the
   * zoom level moves the quantized step at or above the scale, whose tiles outlive the frame and
   * stand in, scaled by a fifth at most, until the exact level is complete; the retained backing
   * plays no part. Idle time builds a pyramid of downsampled copies and a scene-rendered
   * backdrop around the viewport, so a zoom out finds scaled stand-ins. `beginScene` draws what
   * lies behind the tiles, once they are rendered: a tile set aside while its programs compile
   * takes everything recorded before it along, and the screen must not wait for them.
   */
  renderFrame(
    renderer: SkiaRenderer,
    canvas: Canvas,
    graph: SceneGraph,
    contentGeneration: number,
    navigationGeneration: number,
    beginScene?: () => void
  ): TiledSceneFrameResult {
    this.tileCache.beginFrame()
    this.navigationActive = navigating(renderer.navigationPhase)
    const { r, g, b, a } = renderer.pageColor
    const pageColor = `${r},${g},${b},${a}`
    if (renderer.pageDotGrid !== this.dotGrid || pageColor !== this.pageColor) {
      this.redrawFromScratch()
      this.dotGrid = renderer.pageDotGrid
      this.pageColor = pageColor
    }
    this.prepareGeneration(renderer, graph, contentGeneration, navigationGeneration)
    const viewport = frameViewport(renderer)
    const index = this.content.index
    if (!index || !renderer.pageId) {
      beginScene?.()
      return emptyFrameResult()
    }

    // A zoom in motion changes the exact level every frame, and a tile rendered at it is obsolete
    // within a few frames, so while the level moves the frame renders the quantized step at or
    // above the scale instead: its tiles serve every frame until the zoom crosses the next step,
    // and then stand in for the exact level, scaled down by a fifth at most. A zoom that pauses,
    // and a pan, render the exact level under the moving budget.
    const { level, renderLevel } = this.frameLevels(renderer)
    this.viewportBytes = viewportTileBytes(
      renderer.viewportWidth * renderer.dpr,
      renderer.viewportHeight * renderer.dpr
    )
    this.tileCache.setBudget(this.tileCacheBudget(this.viewportBytes, this.memory))
    const { planOptions, background } = this.planFrame(
      renderer.pageId,
      index,
      renderLevel,
      viewport,
      contentGeneration,
      navigationGeneration
    )
    const budgetMs = this.navigationActive ? NAVIGATION_TILE_BUDGET_MS : TILE_FRAME_BUDGET_MS
    const awaitedMs = this.submitAwaiting(budgetMs)
    const plan = planTiles(this.tileCache, planOptions)
    this.enqueue(plan.jobs)
    const metrics = this.scheduler.runFrame(
      (job, remainingMs) => this.executeJob(renderer, graph, index, job, remainingMs),
      Math.max(0, budgetMs - awaitedMs),
      this.firstJobLimit()
    )
    metrics.cancelledJobs += this.cancelledJobs
    this.cancelledJobs = 0
    // A background tile that evicted one of the plan's own levels would render in circles.
    if (background && this.backgroundSaturated) {
      this.cancelledJobs += this.scheduler.discard((job) => job.priority === 'overscan')
      dropBackgroundStages(planOptions)
    }
    // A stage is planned only once the previous one is done, so the plan is taken again after
    // the frame's work to learn whether anything remains for the next frame, and to queue it.
    // While moving, only the visible tiles are planned, and the frame does not re-plan.
    const next = this.navigationActive ? plan : planTiles(this.tileCache, planOptions)
    if (!this.navigationActive) this.enqueue(next.jobs)

    const visible = planTiles(
      this.tileCache,
      {
        pageId: renderer.pageId,
        level,
        viewport,
        overscanTiles: 0,
        navigationGeneration,
        contentGeneration,
        estimateCost: () => 0
      },
      true
    ).visible
    const panning = renderer.navigationPhase === 'pan'
    const { presentation, covered } = this.presentLevel(
      visible,
      renderer.pageId,
      level,
      index.bounds(),
      panning,
      viewport
    )
    beginScene?.()
    canvas.save()
    // Snapped to device pixels, an exact tile lands texel on pixel and copies rather than samples.
    canvas.translate(
      Math.round(renderer.panX * renderer.dpr) / renderer.dpr,
      Math.round(renderer.panY * renderer.dpr) / renderer.dpr
    )
    canvas.scale(renderer.zoom, renderer.zoom)
    drawPresentation(renderer, canvas, presentation)
    canvas.restore()
    for (const { key } of presentation.exact) this.tileCache.markShown(key)

    emitTileFrameTrace({
      contentGeneration,
      metrics,
      tileCacheBytes: this.tileCache.byteSize(),
      tileCacheEntries: this.tileCache.size(),
      visibleTileCount: visible.length,
      presentedTileCount: presentation.exact.length,
      fallbackTileCount: presentation.fallback.length,
      uncoveredAreaCount: presentation.uncovered,
      uncoveredContentAreaCount: presentation.uncoveredContent,
      covered
    })
    this.awaiting.endFrame(covered)
    const settledGenerationKey = `${navigationGeneration}:${contentGeneration}`
    if (covered && !this.navigationActive && this.lastCoveredGeneration !== settledGenerationKey) {
      this.lastCoveredGeneration = settledGenerationKey
      emitTileCoverageComplete(
        level,
        contentGeneration,
        navigationGeneration,
        this.tileCache.size(),
        this.tileCache.byteSize()
      )
    }
    const visiblePending = next.visible.some(
      ({ tile }) => tile?.contentGeneration !== contentGeneration
    )
    return {
      covered,
      pending: visiblePending || !covered,
      backgroundPending:
        !this.navigationActive &&
        (this.scheduler.pending() > 0 || this.awaiting.size() > 0 || this.backgroundWaiting),
      metrics,
      fallbackTileCount: presentation.fallback.length,
      uncoveredAreaCount: presentation.uncovered,
      uncoveredContentAreaCount: presentation.uncoveredContent
    }
  }

  /** The level the frame shows, the exact device scale, and the level it renders tiles at. */
  private frameLevels(renderer: SkiaRenderer): { level: number; renderLevel: number } {
    const scale = renderer.zoom * renderer.dpr
    const level = exactTileLevel(scale)
    const now = this.now()
    if (level !== this.lastLevel) this.levelChangedAt = now
    // A frame between two wheel events sees the level unchanged; only a level held for a while
    // is a pause, or every such frame renders tiles at a scale the zoom leaves at the next one.
    const zooming = renderer.navigationPhase === 'zoom' && now - this.levelChangedAt < ZOOM_PAUSE_MS
    if (level !== this.lastLevel || this.navigationActive) this.backgroundSaturated = false
    this.lastLevel = level
    return { level, renderLevel: zooming ? tileLevel(scale) : level }
  }

  /** The visible tiles as the frame presents them: each level, view, and change whole. */
  private presentLevel(
    visible: TilePlan['visible'],
    pageId: string,
    level: number,
    content: TileWorldBounds | null,
    panning: boolean,
    viewport: TileWorldBounds
  ): { presentation: VisiblePresentation; covered: boolean } {
    const presented = this.levels.present(visible, level, this.navigationActive, panning)
    const { presentation, holding } = this.changes.present(
      (view) => resolveVisible(this.tileCache, presented, pageId, level, content, view),
      viewport
    )
    return { presentation, covered: presentation.exact.length === visible.length && !holding }
  }

  readyPageTiles(renderer: SkiaRenderer, graph: SceneGraph, pageId: string): ReadyPageTiles | null {
    const index = this.content.indexFor(pageId)
    if (!index || renderer.pageId !== pageId || this.hasPendingWork()) {
      return null
    }
    return awaitsRedraw(renderer, graph) ? null : { index, cache: this.tileCache, pageId }
  }

  invalidate(): void {
    this.cancelledJobs += this.scheduler.clear()
    this.awaiting.abandon()
    this.content.reset()
    this.lastCoveredGeneration = ''
    this.lastLevel = null
    this.levels.reset()
    this.backgroundWaiting = false
    this.changes.reset()
    this.costs.clear()
    this.pictureCache.clear()
    this.tileCache.clear()
  }

  private redrawFromScratch(): void {
    this.invalidate()
    this.progress.reset()
  }

  destroy(): void {
    this.invalidate()
    this.progress.reset()
    this.cancelledJobs = 0
    this.navigationActive = false
    this.awaiting.clear()
    this.surfacePool.clear()
  }

  private prepareGeneration(
    renderer: SkiaRenderer,
    graph: SceneGraph,
    contentGeneration: number,
    navigationGeneration: number
  ): void {
    this.cancelledJobs += this.scheduler.setGeneration(navigationGeneration, contentGeneration)
    this.content.sync(graph, renderer.pageId, contentGeneration, {
      pageSwitched: () => this.redrawFromScratch(),
      tooManyStructureChanges: () => this.invalidate()
    })
  }

  /**
   * How far past its budget a frame's first job may run: a moving frame keeps its fallback
   * rather than a dear tile, an idle one always makes progress, or a tile dearer than any limit
   * would never render and its stage never end.
   */
  private firstJobLimit(): number {
    return this.navigationActive ? NAVIGATION_FIRST_TILE_LIMIT_MS : Number.POSITIVE_INFINITY
  }

  /**
   * The frame's plan options: the visible tiles and, while idle and the cache can hold them, the
   * background stages; queued jobs for other levels are discarded, and the cache counts the
   * evictions of the levels the plan needs.
   */
  private planFrame(
    pageId: string,
    index: RenderChunkIndex,
    level: number,
    viewport: TileWorldBounds,
    contentGeneration: number,
    navigationGeneration: number
  ): { planOptions: TilePlanOptions; background: boolean } {
    // Jobs planned at another level draw nothing the viewport shows now; a downsample is cheap
    // and feeds the fallback at any level, so it stays.
    const stages = tileStageLevels(level, index.bounds())
    const { pageBackdrop } = stages
    if (pageBackdrop) this.tileCache.touchLevel(pageId, pageBackdrop.level)
    // The last complete level is what a zoom stands on until the new one is whole: at a zoom
    // from fit there is no coarser page copy, and the levels a zoom passes through would
    // otherwise evict it within a few steps and leave holes at the edges of the view.
    const committed = this.levels.committed
    if (committed !== null && committed !== level) {
      this.tileCache.touchLevel(pageId, committed)
    }
    this.cancelledJobs += this.scheduler.discard(
      (job) =>
        job.kind !== 'downsample' &&
        job.key.level !== level &&
        job.key.level !== stages.backdrop &&
        job.key.level !== pageBackdrop?.level
    )
    const planOptions: TilePlanOptions = {
      pageId,
      level,
      viewport,
      overscanTiles: this.backgroundSaturated ? 0 : TILE_OVERSCAN,
      navigationGeneration,
      contentGeneration,
      estimateCost: (key) => estimateTileCost(index, this.costs, key),
      globalFallbackAvailable: !this.navigationActive,
      visibleFallback: standInLookup(this.tileCache, pageId, level, index.bounds())
    }
    // Background stages wait for idle, a moving frame having only its budget to give, and for
    // the content to have been still a while, so an edit in progress rebuilds the visible tiles
    // alone.
    const quiet = this.now() - this.content.lastChangeAt >= BACKGROUND_QUIET_MS
    const background = !this.navigationActive && !this.backgroundSaturated && quiet
    this.backgroundWaiting = !this.navigationActive && !this.backgroundSaturated && !quiet
    if (background) addBackgroundStages(planOptions, stages)
    this.tileCache.watchLevels(plannedTileLevels(level, stages))
    this.awaiting.beginFrame(
      standInLookup(this.tileCache, pageId, level, index.bounds(), 'unedited')
    )
    return { planOptions, background }
  }

  /** Queues the jobs whose tiles are not already drawn and waiting for their programs. */
  private enqueue(jobs: TileJob[]): void {
    this.scheduler.enqueue(this.awaiting.withoutWaiting(jobs))
  }

  /** Installs the waiting tiles whose programs are ready, and returns the time it took. */
  submitAwaiting(budgetMs = TILE_FRAME_BUDGET_MS): number {
    if (this.awaiting.size() === 0) return 0
    const startedAt = this.now()
    this.awaiting.submitReady(
      () => this.now() - startedAt < budgetMs,
      (tile, { contentGeneration, visible, drawnInMs }) => {
        const elapsed = drawnInMs + tile.flushMs + tile.snapshotMs
        this.costs.record(tile.key, elapsed, tile.chunkCount)
        this.installTile(tile, contentGeneration, visible)
      }
    )
    return this.now() - startedAt
  }

  private executeJob(
    renderer: SkiaRenderer,
    graph: SceneGraph,
    index: RenderChunkIndex,
    job: TileJob,
    remainingMs: number
  ) {
    // Earlier jobs of the batch filled the queue: the next plan asks for this tile again.
    if (!this.awaiting.hasRoomFor(job)) return { renderMs: 0, overBudget: false, awaiting: true }
    const startedAt = this.now()
    if (
      job.kind !== 'downsample' &&
      !this.recordPictures(renderer, graph, index, job, remainingMs)
    ) {
      return { renderMs: this.now() - startedAt, overBudget: false, deferred: true }
    }
    const tile =
      job.kind === 'downsample'
        ? this.downsample(renderer, job)
        : drawTile(renderer, graph, index, job.key, this.pictureCache, this.surfacePool)
    if (!tile) return { renderMs: 0, overBudget: job.kind !== 'downsample' }
    const { contentGeneration } = job
    const visible = isVisibleJob(job)
    const rendered = isDrawnTile(tile) ? this.awaiting.submit(tile, job) : tile
    const elapsed = this.now() - startedAt
    if (!rendered && isDrawnTile(tile)) {
      this.awaiting.add({ tile, contentGeneration, visible, drawnInMs: elapsed })
      return { renderMs: elapsed, overBudget: false, awaiting: true }
    }
    if (!rendered) return { renderMs: elapsed, overBudget: false }
    if (job.kind !== 'downsample') this.costs.record(job.key, elapsed, rendered.chunkCount)
    this.installTile(rendered, contentGeneration, visible)
    return tileJobResult(rendered, TILE_FRAME_BUDGET_MS)
  }

  /** Keeps a rendered tile, unless the content changed since it was drawn. */
  private installTile(tile: RenderedTile, contentGeneration: number, visible: boolean): void {
    if (contentGeneration !== this.content.generation) {
      deleteRenderedTile(tile)
      return
    }
    this.tileCache.takeWatchedEvictions()
    this.tileCache.install(tile, contentGeneration)
    if (visible) {
      this.visibleTilesRendered++
      this.progress.advance()
      this.progress.startPass()
    } else if (this.tileCache.takeWatchedEvictions() > 0) {
      this.backgroundSaturated = true
    }
  }

  private recordPictures(
    renderer: SkiaRenderer,
    graph: SceneGraph,
    index: RenderChunkIndex,
    job: TileJob,
    remainingMs: number
  ): boolean {
    this.progress.useFonts(renderer.fontGeneration)
    const nodesBefore = this.progress.recordedNodes()
    const complete = recordTilePictures(
      renderer,
      graph,
      index,
      this.pictureCache,
      this.recordingProgress,
      job.key,
      { now: this.now, remainingMs },
      (chunk) => {
        if (isVisibleJob(job)) this.progress.recordNode(chunk.nodeId)
      }
    )
    if (!complete && this.progress.recordedNodes() > nodesBefore) this.progress.advance()
    return complete
  }

  startRecordingPassForPreviews(previewKeys: ReadonlySet<string>): void {
    this.progress.decodePreviews(previewKeys)
  }

  /** Null when a child has gone since the job was planned; the next plan decides again. */
  private downsample(renderer: SkiaRenderer, job: TileJob) {
    const children: CachedTile[] = []
    for (const childKey of childTileKeys(job.key)) {
      const child = this.tileCache.getIfPresent(childKey)
      if (!child || child.contentGeneration !== job.contentGeneration) return null
      children.push(child)
    }
    return downsampleTile(renderer, job.key, children, this.surfacePool)
  }

  /** Whether the cache holds a fresh tile for `key`. */
  isRendered(key: TileKey): boolean {
    return this.tileCache.getIfPresent(key)?.contentGeneration === this.content.generation
  }
}
