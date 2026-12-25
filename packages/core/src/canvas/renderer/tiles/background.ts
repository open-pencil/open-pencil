import type { TileEvictions, TileImageCache } from './cache'
import { planPageBackdropJobs, type TilePlanOptions } from './planner'

/**
 * How long after a content change the background stages wait: an edit in progress, such as
 * typing, invalidates the page copy and the backdrop under it at every keystroke, and a coarse
 * tile over thousands of chunks costs a frame or more to render from the scene, so they are
 * rebuilt once the content has been still for this long.
 */
const BACKGROUND_QUIET_MS = 300
/**
 * How long edits that never pause that long hold back the page copy: an agent writing layer
 * after layer would otherwise leave the minimap, drawn from it, behind until it finished.
 */
const PAGE_COPY_WAIT_MS = 1000

/**
 * The background stages a frame may plan: none, the page copy alone, the page copy along with the
 * visible tiles once edits have held it back too long, or every one.
 */
export type DueStages = 'none' | 'page-copy' | 'late-page-copy' | 'all'

/** Which background stages the full cache has no room for beside the tiles the plan needs. */
type CrowdedOut = 'none' | 'later-stages' | 'every-stage'

/** Which background stages may run, by how long the content was still and what the cache holds. */
export class BackgroundSchedule {
  /** Since when edits have held the page copy back; null while the content is still. */
  private heldBackSince: number | null = null
  /**
   * Set when a background tile evicted one the plan needs: stages the cache cannot hold stop
   * rather than render each other out until the view changes. The page copy is a few tiles and
   * stops only once it takes the place of tiles in use, not with the stages after it, and is
   * tried again after the next edit: tiles holding what they showed before a change take twice
   * the room for a while. A cache resized since may hold every stage.
   */
  private crowdedOut: CrowdedOut = 'none'
  /** The content change and cache budget of the last frame, which `crowdedOut` was found at. */
  private lastChangeAt = Number.NEGATIVE_INFINITY
  private cacheBudget = 0
  private pageCopyLevel: number | undefined
  /** The last frame withheld stages for the quiet spell: frames must go on. */
  waiting = false

  constructor(private readonly now: () => number) {}

  /** Whether the ring around the view and the stages after the page copy still fit. */
  get hasRoom(): boolean {
    return this.crowdedOut === 'none'
  }

  /** The view moved on, so the stages may fit around it. */
  viewChanged(): void {
    this.crowdedOut = 'none'
  }

  /** What a frame may plan when the content last changed at `lastChangeAt`. */
  due(lastChangeAt: number, cache: TileImageCache, pageCopyLevel?: number): DueStages {
    const cacheBudget = cache.budget()
    if (cacheBudget !== this.cacheBudget) this.crowdedOut = 'none'
    else if (lastChangeAt !== this.lastChangeAt && !this.hasRoom) this.crowdedOut = 'later-stages'
    this.lastChangeAt = lastChangeAt
    this.cacheBudget = cacheBudget
    this.pageCopyLevel = pageCopyLevel
    const now = this.now()
    const quiet = now - lastChangeAt >= BACKGROUND_QUIET_MS
    if (quiet) this.heldBackSince = null
    else this.heldBackSince ??= now
    this.waiting = !quiet && this.crowdedOut !== 'every-stage'
    if (this.crowdedOut === 'every-stage') return 'none'
    if (quiet) return this.hasRoom ? 'all' : 'page-copy'
    const late = this.heldBackSince !== null && now - this.heldBackSince >= PAGE_COPY_WAIT_MS
    return late ? 'late-page-copy' : 'none'
  }

  /** Notes what keeping a background tile of `level` evicted. */
  evicted(level: number, { inUse, watched }: TileEvictions): void {
    if (level === this.pageCopyLevel) {
      if (inUse > 0) this.crowdedOut = 'every-stage'
    } else if (watched > 0 && this.hasRoom) {
      this.crowdedOut = 'later-stages'
    }
  }

  /** Leaves out of the plan what the frame's work found no room for. */
  dropCrowdedOut(options: TilePlanOptions): void {
    options.overscanTiles = 0
    delete options.backdrop
    delete options.pyramid
    if (this.crowdedOut === 'every-stage') delete options.pageBackdrop
  }

  /** Once a late page copy shows the page as it is now, edits hold the next one back anew. */
  endFrame(cache: TileImageCache, options: TilePlanOptions): void {
    if (options.pageBackdropLate && planPageBackdropJobs(cache, options).length === 0) {
      this.heldBackSince = this.now()
    }
  }
}
