import type { TilePlanOptions } from './planner'

/** Tile work per frame while the view rests. */
export const TILE_FRAME_BUDGET_MS = 8
/**
 * Tile work per frame while a page copy that edits held back too long is drawn: they leave about
 * a frame between them, and the usual budget spent on the visible tiles would never finish it.
 */
const LATE_PAGE_COPY_BUDGET_MS = 32
/** Tile work per frame while the viewport moves, leaving the rest to input and presentation. */
const NAVIGATION_TILE_BUDGET_MS = 2

/** How long a frame's tile work may take. */
export function tileBudgetMs(navigating: boolean, options: TilePlanOptions): number {
  if (navigating) return NAVIGATION_TILE_BUDGET_MS
  return options.pageBackdropLate ? LATE_PAGE_COPY_BUDGET_MS : TILE_FRAME_BUDGET_MS
}
