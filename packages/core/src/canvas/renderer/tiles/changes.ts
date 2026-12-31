import type { TileImageCache, TileView } from './cache'
import type { TileWorldBounds } from './geometry'
import type { VisiblePresentation } from './presentation'

/**
 * How long the view goes on showing the page from before a change while the change is drawn:
 * long enough for a large layer an agent places, short enough that a tile which cannot render
 * yet, such as one waiting for an image, does not hold back everything else.
 */
const CHANGE_HOLD_LIMIT_MS = 1000

/**
 * Shows each change whole. While the tiles under a change are drawn again, a frame at a time,
 * the view goes on showing the page from before it, tiles already redrawn included, and shows
 * the change once every visible area over the content is drawn after it, so a large layer an
 * agent places never fills in tile by tile, nor shows through an old stand-in as a hole while
 * the view moves to it.
 */
export class ChangePresentation {
  private heldSince: number | null = null
  /**
   * Whether the view showed a change before it was all drawn: going back to the page from before
   * it would undo the change on screen for a moment.
   */
  private shownUnfinished = false

  constructor(
    private readonly cache: TileImageCache,
    private readonly now: () => number
  ) {}

  /**
   * The view of the visible tiles to draw, and whether it holds the page from before a change;
   * `resolve` resolves them in a view, and `shown` is the world area the frame shows.
   */
  present(
    resolve: (view: TileView) => VisiblePresentation,
    shown: TileWorldBounds
  ): { presentation: VisiblePresentation; holding: boolean } {
    const latest = resolve('latest')
    if (!latest.beforeChange) return this.show(latest, shown)
    const current = resolve('current')
    if (current.incompleteContent === 0) return this.show(current, shown)
    this.heldSince ??= this.now()
    if (!this.shownUnfinished && this.now() - this.heldSince < CHANGE_HOLD_LIMIT_MS) {
      const previous = resolve('previous')
      // A view moving over the page reaches places drawn only since the change began: holding the
      // page from before it would leave holes there.
      if (
        previous.uncoveredContent <= latest.uncoveredContent &&
        previous.incompleteContent <= latest.incompleteContent
      ) {
        return { presentation: previous, holding: true }
      }
    }
    this.shownUnfinished = true
    return { presentation: latest, holding: false }
  }

  reset(): void {
    this.heldSince = null
    this.shownUnfinished = false
  }

  /** Shows the view after every change, letting go of what the tiles it shows whole held. */
  private show(presentation: VisiblePresentation, shown: TileWorldBounds) {
    this.reset()
    this.cache.releaseHeld(shown, presentation.incompleteContent === 0)
    return { presentation, holding: false }
  }
}
