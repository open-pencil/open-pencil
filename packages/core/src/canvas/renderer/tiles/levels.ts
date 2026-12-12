import { tileKeyString } from './geometry'
import type { TilePlan } from './planner'

/**
 * Which of the visible tiles a frame presents. A level arrives whole: until every visible tile
 * exists, those that do stay hidden behind the nearest level, which the zoom just rendered, or
 * behind the page colour when a page is first shown, and the level is committed once they all
 * exist. A pan presents tiles as they land. At rest, what the view did not show the frame before,
 * as after it jumps to an agent's work or to a selection, arrives whole too: those tiles wait for
 * the last one missing, so a layer placed out of view never appears a tile at a time, while the
 * tiles already shown stay.
 */
export class LevelPresentation {
  /**
   * The level whose visible tiles have all been presented at once. Another level's tiles are
   * held back, with the nearest level scaled in their place, until every visible one exists, so
   * a zoom ends with the viewport sharpening in one frame rather than tile by tile.
   */
  committed: number | null = null
  /**
   * The level a pan showed, until it commits: its tiles present as they land, since a pan keeps
   * revealing tiles never rendered. Any other level, a zoom's included, still arrives whole.
   */
  private panLevel: number | null = null
  /** The tiles the last frame presented, by key. */
  private shown = new Set<string>()

  present(
    visible: TilePlan['visible'],
    level: number,
    navigating: boolean,
    panning: boolean
  ): TilePlan['visible'] {
    // Recorded here, after the frame's resets, so the first frame of a pan already counts.
    if (panning) this.panLevel = level
    const complete = visible.every(({ tile }) => tile !== null)
    if (this.committed !== level && complete) this.committed = level
    if (this.committed === level && !navigating) this.panLevel = null
    const whole = this.committed === level || this.panLevel === level
    const arriving = !navigating && !complete
    const presented = visible.map(({ key, tile }) => {
      const id = tileKeyString(key)
      const show = whole && (!arriving || this.shown.has(id))
      return { key, tile: show ? tile : null }
    })
    this.shown = new Set(
      presented.flatMap(({ key, tile }) => (tile === null ? [] : [tileKeyString(key)]))
    )
    return presented
  }

  reset(): void {
    this.committed = null
    this.panLevel = null
    this.shown.clear()
  }
}
