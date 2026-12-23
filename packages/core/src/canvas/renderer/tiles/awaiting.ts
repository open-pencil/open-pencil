import { isSameTile, type TileKey, tileTouches, type TileWorldBounds } from './geometry'
import { type DrawnTile, releaseTileSurface, type RenderedTile, submitTile } from './render'
import type { TileJob } from './scheduler'
import type { TileSurfacePool } from './surface-pool'

/** Each holds a surface, so a zoom through many levels cannot pile them up. */
export const MAX_AWAITING_TILES = 64
/** With the abandoned ones, which cannot be let go until their programs are ready. */
export const MAX_HELD_TILES = 2 * MAX_AWAITING_TILES

export interface AwaitingTile {
  tile: DrawnTile
  contentGeneration: number
  visible: boolean
  /** The time drawing it took, which its submission adds to. */
  drawnInMs: number
  /** Its image is no longer wanted, but its draws may still fill textures others use. */
  abandoned: boolean
}

/**
 * Tiles drawn whose WebGL programs are still compiling. They wait here across frames, rather than
 * in the scheduler, whose jobs a moving viewport replaces every frame.
 */
export class AwaitingTiles {
  private readonly tiles = new Set<AwaitingTile>()
  private shown = false
  private standsIn: (key: TileKey) => boolean = () => false

  constructor(private readonly surfacePool: TileSurfacePool) {}

  /** `standsIn` says whether cached tiles show all of a tile's area without missing an edit. */
  beginFrame(standsIn: (key: TileKey) => boolean): void {
    this.standsIn = standsIn
  }

  /** Once a frame has `covered` the view, a tile missing from it leaves a hole. */
  endFrame(covered: boolean): void {
    this.shown ||= covered
  }

  /**
   * Whether a tile may wait for its programs: one out of view, one of a page not shown whole yet,
   * and one others stand in for. Otherwise the view would lose what it already showed, such as a
   * layer just drawn, until the programs are ready. Nor does a page wait for abandoned tiles
   * to make room for its own.
   */
  allows(job: TileJob): boolean {
    if (job.priority === 'overscan' || this.standsIn(job.key)) return true
    return !this.shown && !this.filledByAbandoned()
  }

  private filledByAbandoned(): boolean {
    return this.tiles.size >= MAX_HELD_TILES && this.wanted() < MAX_AWAITING_TILES
  }

  private wanted(): number {
    let count = 0
    for (const waiting of this.tiles) if (!waiting.abandoned) count++
    return count
  }

  /** The jobs still to run: a tile already waiting is not drawn again unless it may not wait. */
  withoutWaiting(jobs: TileJob[]): TileJob[] {
    return jobs.filter(
      (job) => !this.allows(job) || (this.hasRoomFor(job) && !this.waitingFor(job.key))
    )
  }

  /** Whether `job`'s tile could be kept if it has to wait; one that may not wait needs no room. */
  hasRoomFor(job: TileJob): boolean {
    if (!this.allows(job)) return true
    return this.tiles.size < MAX_HELD_TILES && this.wanted() < MAX_AWAITING_TILES
  }

  /** Submits the tile `job` drew, at once if it may not wait; one still waiting is outdone by it. */
  submit(tile: DrawnTile, job: TileJob): RenderedTile | null {
    if (this.allows(job)) return submitTile(tile, this.surfacePool)
    const waiting = this.waitingFor(job.key)
    if (waiting) waiting.abandoned = true
    return submitTile(tile, this.surfacePool, true)
  }

  add(waiting: Omit<AwaitingTile, 'abandoned'>): void {
    this.tiles.add({ ...waiting, abandoned: false })
  }

  size(): number {
    return this.tiles.size
  }

  /**
   * Submits the tiles whose programs are ready, visible ones first, until `hasTime` says no, and
   * hands over those still wanted. The first is submitted whatever the time, so they always finish.
   */
  submitReady(
    hasTime: () => boolean,
    onRendered: (tile: RenderedTile, waiting: AwaitingTile) => void
  ): void {
    const ordered = [...this.tiles].sort((a, b) => Number(b.visible) - Number(a.visible))
    let submitted = 0
    for (const waiting of ordered) {
      if (submitted > 0 && !hasTime()) return
      const rendered = submitTile(waiting.tile, this.surfacePool)
      if (!rendered) continue
      submitted++
      this.tiles.delete(waiting)
      if (waiting.abandoned) rendered.image?.delete()
      else onRendered(rendered, waiting)
    }
  }

  /** The page is at `contentGeneration`, which they show too but for what `invalidateBounds` says. */
  advanceGeneration(contentGeneration: number): void {
    for (const waiting of this.tiles) waiting.contentGeneration = contentGeneration
  }

  /** What lies under `bounds` changed since the tiles there were drawn: they are drawn again. */
  invalidateBounds(bounds: TileWorldBounds): void {
    for (const waiting of this.tiles) {
      if (tileTouches(waiting.tile.key, bounds)) waiting.abandoned = true
    }
  }

  private waitingFor(key: TileKey): AwaitingTile | undefined {
    for (const waiting of this.tiles) {
      if (!waiting.abandoned && isSameTile(waiting.tile.key, key)) return waiting
    }
    return undefined
  }

  /** The page they show is gone or redrawn: they finish without being shown. */
  abandon(): void {
    for (const waiting of this.tiles) waiting.abandoned = true
    this.shown = false
  }

  /** Drops them unsubmitted, as the canvas they were drawn for goes. */
  clear(): void {
    for (const { tile } of this.tiles) releaseTileSurface(tile, this.surfacePool)
    this.tiles.clear()
  }
}
