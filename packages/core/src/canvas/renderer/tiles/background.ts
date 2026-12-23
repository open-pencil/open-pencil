import type { TileImageCache } from './cache'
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

/** The background stages a frame may plan: none, the page copy alone, or every one. */
export type DueStages = 'none' | 'page-copy' | 'all'

/** When the background stages may run while the content keeps changing. */
export class BackgroundTiming {
  /** Since when edits have held the page copy back; null while the content is still. */
  private heldBackSince: number | null = null

  constructor(private readonly now: () => number) {}

  /** What a frame may plan when the content last changed at `lastChangeAt`. */
  due(lastChangeAt: number): DueStages {
    const now = this.now()
    if (now - lastChangeAt >= BACKGROUND_QUIET_MS) {
      this.heldBackSince = null
      return 'all'
    }
    this.heldBackSince ??= now
    return now - this.heldBackSince >= PAGE_COPY_WAIT_MS ? 'page-copy' : 'none'
  }

  /** Once a late page copy shows the page as it is now, edits hold the next one back anew. */
  endFrame(cache: TileImageCache, options: TilePlanOptions): void {
    if (options.pageBackdropLate && planPageBackdropJobs(cache, options).length === 0) {
      this.heldBackSince = this.now()
    }
  }
}
