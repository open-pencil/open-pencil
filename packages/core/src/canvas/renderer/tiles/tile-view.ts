import { intersectVisualBounds } from '@open-pencil/scene-graph/geometry'

import type { CachedTile, TileView } from './cache'
import { cutCoverage, intersectRegions, regionsCover, subtractRegions } from './edited-regions'
import { tileWorldBounds, type TileWorldBounds } from './geometry'

/** The tile as `view` draws it, or null when the view has no image of it. */
export function tileInView(tile: CachedTile, view: TileView): CachedTile | null {
  if (view === 'previous' && tile.previous) {
    const { image, edits, missing, revealed } = tile.previous
    if (missing && !revealed?.length) return null
    const excluded = missing ? [tileWorldBounds(tile.key)] : edits?.retired
    const available = missing ? [] : edits?.available
    return { ...tile, image, edits, excluded, available, revealed }
  }
  const onlyCurrent = view === 'current' || (view === 'unedited' && !tile.refining)
  if (onlyCurrent && tile.outdated) {
    // A non-edit invalidation has no reliable partial current coverage.
    if (!tile.edits || tile.refining) return null
    let available = tile.edits.available
    const excluded = [...tile.edits.retired]
    for (const pending of tile.edits.pending) {
      const cut = cutCoverage(available, pending)
      available = cut.remaining
      for (const region of cut.removed) excluded.push(region)
    }
    return { ...tile, excluded, available }
  }
  return tile.edits?.retired.length
    ? { ...tile, excluded: tile.edits.retired, available: tile.edits.available }
    : tile
}

/** Whether the previous view differs over this area, rather than somewhere offscreen. */
export function differsBeforeChange(tile: CachedTile, area?: TileWorldBounds): boolean {
  if (!tile.outdated && !tile.previous) return false
  if (tile.outdated && (!tile.edits || (!area && tile.edits.pending.length > 0))) return true
  if (tile.previous && (!area || !tile.previous.edits)) return true
  return Boolean(
    area &&
    (tile.edits?.pending.some((region) => intersectVisualBounds(region, area)) ||
      tile.previous?.edits?.pending.some((region) => intersectVisualBounds(region, area)))
  )
}

function baseCoverage(tile: CachedTile, area: TileWorldBounds): TileWorldBounds[] {
  const overlap = intersectVisualBounds(tileWorldBounds(tile.key), area)
  if (!overlap) return []
  // Each view supplies its incrementally maintained complement rather than subtracting
  // its entire edit history on every lookup.
  if (tile.available) return intersectRegions(tile.available, overlap)
  const cuts = tile.excluded?.filter((region) => intersectVisualBounds(overlap, region)) ?? []
  return subtractRegions([overlap], cuts)
}

function revealedCoverage(
  tile: CachedTile,
  area: TileWorldBounds,
  emptyOnly = false
): TileWorldBounds[] {
  const parts: TileWorldBounds[] = []
  for (const piece of tile.revealed ?? []) {
    if (emptyOnly && piece.image) continue
    for (const region of piece.regions) {
      const overlap = intersectVisualBounds(region, area)
      if (overlap) parts.push(overlap)
    }
  }
  return parts
}

/** The parts of this tile's requested area its view can actually draw. */
export function tileCoverage(tile: CachedTile, area: TileWorldBounds): TileWorldBounds[] {
  const base = baseCoverage(tile, area)
  return tile.revealed?.length ? base.concat(revealedCoverage(tile, area)) : base
}

/** The parts that draw only the page background. */
export function emptyTileCoverage(tile: CachedTile, area: TileWorldBounds): TileWorldBounds[] {
  return (tile.image ? [] : baseCoverage(tile, area)).concat(revealedCoverage(tile, area, true))
}

/** The holes in an exact tile view, including any regions filled by its held pieces. */
export function tileHoles(
  tile: CachedTile | null,
  area: TileWorldBounds,
  coverage?: TileWorldBounds[]
): TileWorldBounds[] {
  if (!tile || coverage?.length === 0) return [area]
  // Returned views have disjoint masks; derive their holes directly rather than
  // subtracting hundreds of available rectangles from the whole tile.
  if (tile.available && tile.excluded) {
    const holes = intersectRegions(tile.excluded, area)
    return tile.revealed?.length ? subtractRegions(holes, revealedCoverage(tile, area)) : holes
  }
  return subtractRegions([area], coverage ?? tileCoverage(tile, area))
}

/** Whether the requested area of a tile is wholly available in this view. */
export function tileCovers(tile: CachedTile, area: TileWorldBounds): boolean {
  if (!tile.excluded?.some((region) => intersectVisualBounds(region, area))) return true
  const overlap = intersectVisualBounds(tileWorldBounds(tile.key), area)
  return Boolean(overlap && tile.revealed?.length && tileHoles(tile, overlap).length === 0)
}

/** Clipped stand-ins may fill one another's holes across levels. */
export function combinedCoverageIsComplete(tiles: CachedTile[], area: TileWorldBounds): boolean {
  return (
    tiles.some((tile) => tile.excluded?.length) &&
    regionsCover(
      area,
      tiles.flatMap((tile) => tileCoverage(tile, area))
    )
  )
}

/** Whether any of the stand-in's visible area is available. */
export function tileHasCoverage(tile: CachedTile, area: TileWorldBounds): boolean {
  return !tile.excluded?.length || tileCoverage(tile, area).length > 0
}

/** A clipped farther level may form a complete base together with the nearer overlays. */
export function isCompleteFallbackBase(
  complete: boolean,
  tiles: CachedTile[],
  nearer: CachedTile[][],
  area: TileWorldBounds
): boolean {
  return complete || combinedCoverageIsComplete(tiles.concat(nearer.flat()), area)
}
