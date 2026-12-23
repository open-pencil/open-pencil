import type { SkiaRenderer } from '#core/canvas/renderer/skia'

import type { TileWorldBounds } from './geometry'
import { emptyTileSchedulerMetrics, type TileSchedulerMetrics } from './scheduler'

export interface TiledSceneFrameResult {
  /** Every visible tile exists at the current level. */
  covered: boolean
  /** Visible tiles are still outstanding: settlement waits for this. */
  pending: boolean
  /**
   * Work beyond the visible tiles remains, the overscan ring, the page copy, the pyramid, or
   * the backdrop ring, which only proceeds in frames, so the caller should keep scheduling them.
   */
  backgroundPending: boolean
  metrics: TileSchedulerMetrics
  /** Tiles of other levels drawn, scaled, where the current level has none yet. */
  fallbackTileCount: number
  /** Visible tile areas no level covers; they show the page colour until their tiles render. */
  uncoveredAreaCount: number
  /** Those of the uncovered areas that lie over the page's content rather than empty canvas. */
  uncoveredContentAreaCount: number
}

/** What a frame without a page to draw reports. */
export function emptyFrameResult(): TiledSceneFrameResult {
  return {
    covered: false,
    pending: false,
    backgroundPending: false,
    metrics: emptyTileSchedulerMetrics(),
    fallbackTileCount: 0,
    uncoveredAreaCount: 1,
    uncoveredContentAreaCount: 1
  }
}

/** The part of the page the screen shows. */
export function frameViewport(
  r: Pick<SkiaRenderer, 'panX' | 'panY' | 'zoom' | 'viewportWidth' | 'viewportHeight'>
): TileWorldBounds {
  return {
    minX: -r.panX / r.zoom,
    minY: -r.panY / r.zoom,
    maxX: (-r.panX + r.viewportWidth) / r.zoom,
    maxY: (-r.panY + r.viewportHeight) / r.zoom
  }
}
