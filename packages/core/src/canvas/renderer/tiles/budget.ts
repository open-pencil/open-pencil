/** Tile work per frame while the view rests. */
export const TILE_FRAME_BUDGET_MS = 8
/** Tile work per frame while the viewport moves, leaving the rest to input and presentation. */
export const NAVIGATION_TILE_BUDGET_MS = 2
/**
 * Time of its own a frame gives a page copy that edits held back too long: such edits leave about
 * a frame between them, and the visible tiles they change would take all the usual budget.
 */
export const LATE_PAGE_COPY_BUDGET_MS = 24
/** The one tile a moving frame may still afford past its budget; dearer tiles wait for idle. */
export const NAVIGATION_FIRST_TILE_LIMIT_MS = 4
