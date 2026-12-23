import type { SkiaRenderer } from '#core/canvas/renderer/skia'
import { screenXToWorld, screenYToWorld } from '#core/geometry/viewport'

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
    minX: screenXToWorld(r, 0),
    minY: screenYToWorld(r, 0),
    maxX: screenXToWorld(r, r.viewportWidth),
    maxY: screenYToWorld(r, r.viewportHeight)
  }
}

/**
 * Readies `r` for a frame drawn directly, which shows the whole scene without tiles. The tiles
 * still waiting for their programs hold surfaces, so they are submitted all the same.
 */
export function passOverTiles(r: SkiaRenderer): void {
  r.tiledScenePending = false
  r.tiledSceneCovered = true
  r.tiledScene.submitAwaiting()
  if (r.tiledScene.awaiting.size() > 0) r.tiledSceneBackgroundPending = true
}
