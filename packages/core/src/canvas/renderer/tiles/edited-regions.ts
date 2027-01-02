import { intersectVisualBounds } from '@open-pencil/scene-graph/geometry'

import { tileWorldBounds, type TileKey, type TileWorldBounds } from './geometry'

/** What changed since an image was drawn, and the edited parts it can no longer show. */
export interface TileEditedRegions {
  pending: TileWorldBounds[]
  retired: TileWorldBounds[]
  /** Disjoint remaining coverage, updated only by newly retired regions. */
  available: TileWorldBounds[]
}

export function containsBounds(outer: TileWorldBounds, inner: TileWorldBounds): boolean {
  return (
    outer.minX <= inner.minX &&
    outer.minY <= inner.minY &&
    outer.maxX >= inner.maxX &&
    outer.maxY >= inner.maxY
  )
}

/** Subtract a rectangle without including any untouched gaps. */
export function subtractBounds(area: TileWorldBounds, cut: TileWorldBounds): TileWorldBounds[] {
  const overlap = intersectVisualBounds(area, cut)
  if (!overlap) return [area]
  const parts: TileWorldBounds[] = []
  if (area.minY < overlap.minY) parts.push({ ...area, maxY: overlap.minY })
  if (overlap.maxY < area.maxY) parts.push({ ...area, minY: overlap.maxY })
  const middle = { ...area, minY: overlap.minY, maxY: overlap.maxY }
  if (area.minX < overlap.minX) parts.push({ ...middle, maxX: overlap.minX })
  if (overlap.maxX < area.maxX) parts.push({ ...middle, minX: overlap.maxX })
  return parts
}

export function subtractRegions(
  areas: TileWorldBounds[],
  cuts: readonly TileWorldBounds[]
): TileWorldBounds[] {
  for (const cut of cuts) {
    areas = areas.flatMap((area) => subtractBounds(area, cut))
    if (areas.length === 0) break
  }
  return areas
}

/** The overlap of a disjoint region set with an area, with no re-subtraction of old edits. */
export function intersectRegions(
  regions: readonly TileWorldBounds[],
  area: TileWorldBounds
): TileWorldBounds[] {
  const parts: TileWorldBounds[] = []
  for (const region of regions) {
    const overlap = intersectVisualBounds(region, area)
    if (overlap) parts.push(overlap)
  }
  return parts
}

/** Remove one cut from disjoint coverage, returning the newly covered part of the cut. */
export function cutCoverage(available: TileWorldBounds[], cut: TileWorldBounds) {
  const remaining: TileWorldBounds[] = []
  const removed: TileWorldBounds[] = []
  for (const region of available) {
    const overlap = intersectVisualBounds(region, cut)
    if (overlap) {
      removed.push(overlap)
      for (const part of subtractBounds(region, overlap)) remaining.push(part)
    } else remaining.push(region)
  }
  return { remaining, removed }
}

/** Whether a union of rectangles covers the area, without subtracting each from every hole. */
export function regionsCover(area: TileWorldBounds, regions: readonly TileWorldBounds[]): boolean {
  const events = intersectRegions(regions, area).flatMap((region) => [
    { y: region.minY, region, starts: true },
    { y: region.maxY, region, starts: false }
  ])
  events.sort((a, b) => a.y - b.y)
  const active = new Set<TileWorldBounds>()
  let y = area.minY
  for (const event of events) {
    if (event.y > y) {
      let edge = area.minX
      for (const region of [...active].sort((a, b) => a.minX - b.minX)) {
        if (region.minX > edge) return false
        edge = Math.max(edge, region.maxX)
        if (edge >= area.maxX) break
      }
      if (edge < area.maxX) return false
      y = event.y
    }
    if (event.starts) active.add(event.region)
    else active.delete(event.region)
  }
  return y >= area.maxY
}

/** Combine contained regions and unions that are still rectangles. */
export function includeRegion(regions: TileWorldBounds[], area: TileWorldBounds): void {
  let combined = area
  for (let i = regions.length - 1; i >= 0; i--) {
    const region = regions[i]
    if (containsBounds(region, combined)) return
    if (containsBounds(combined, region)) {
      regions.splice(i, 1)
      continue
    }
    const sameX =
      region.minX === combined.minX &&
      region.maxX === combined.maxX &&
      region.minY <= combined.maxY &&
      region.maxY >= combined.minY
    const sameY =
      region.minY === combined.minY &&
      region.maxY === combined.maxY &&
      region.minX <= combined.maxX &&
      region.maxX >= combined.minX
    if (sameX || sameY) {
      combined = {
        minX: Math.min(region.minX, combined.minX),
        minY: Math.min(region.minY, combined.minY),
        maxX: Math.max(region.maxX, combined.maxX),
        maxY: Math.max(region.maxY, combined.maxY)
      }
      regions.splice(i, 1)
    }
  }
  regions.push(combined)
}

export function rememberTileEdit(
  edits: TileEditedRegions | undefined,
  key: TileKey,
  bounds: TileWorldBounds,
  includeRetired = false
): TileEditedRegions | undefined {
  const tile = tileWorldBounds(key)
  if (!intersectVisualBounds(tile, bounds)) return edits
  // Rasterization colors source texels crossing an edge; linear fallback also samples
  // half a texel beyond it. Keep that sampling footprint pending with the edit.
  const texel = 1 / key.level
  const area = intersectVisualBounds(tile, {
    minX: tile.minX + Math.floor((bounds.minX - tile.minX) * key.level) * texel - texel / 2,
    minY: tile.minY + Math.floor((bounds.minY - tile.minY) * key.level) * texel - texel / 2,
    maxX: tile.minX + Math.ceil((bounds.maxX - tile.minX) * key.level) * texel + texel / 2,
    maxY: tile.minY + Math.ceil((bounds.maxY - tile.minY) * key.level) * texel + texel / 2
  })
  if (!area) return edits
  const regions = edits ?? { pending: [], retired: [], available: [tile] }
  const parts = includeRetired ? [area] : intersectRegions(regions.available, area)
  for (const part of parts) includeRegion(regions.pending, part)
  return regions
}

/** Only the portions actually presented can no longer draw from this old image. */
export function retireTileEdits(
  edits: TileEditedRegions,
  shown: TileWorldBounds
): TileWorldBounds[] {
  const retired: TileWorldBounds[] = []
  const remaining: TileWorldBounds[] = []
  for (const region of edits.pending) {
    const overlap = intersectVisualBounds(region, shown)
    if (!overlap) {
      remaining.push(region)
      continue
    }
    retired.push(overlap)
    // Subtract only this newly shown portion. Earlier cuts are already accounted for.
    const { remaining: available, removed } = cutCoverage(edits.available, overlap)
    if (removed.length) {
      edits.available = available
      for (const part of removed) includeRegion(edits.retired, part)
    }
    for (const part of subtractBounds(region, overlap)) remaining.push(part)
  }
  edits.pending = remaining
  return retired
}
